import path from 'node:path';
import { pMapSettled } from 'p-map';
import {
    bundleRelativePath,
    installedDependenciesFolderName,
    packageManifestFilePath
} from '../common/package-layout.ts';
import { isRuntimeCodeTargetPath } from '../dead-code-eliminator/liveness/runtime-code.ts';
import {
    collectDeadCodeEliminationOutputIssues
} from '../dead-code-eliminator/invariants/output-invariants.ts';
import type { FileDescription } from '../file-manager/file-description.ts';
import type { ExecutableField } from '../package-surface/package-shape.ts';
import type { PublishedPackageWithManifest } from '../published-package/published-package.ts';

import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import {
    collectProbeIssues,
    type PublishedArtifactSmokeGateDependencies,
    type RuntimeExportTarget
} from './published-artifact-smoke-probe.ts';

const maximumConcurrentArtifactWrites = 16;

type PublishedArtifactSmokeGateInput = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly bundle: PublishedPackageWithManifest;
    readonly extraFiles: readonly FileDescription[];
    readonly dependencyBundles: readonly PublishedPackageWithManifest[];
};

export type PublishedArtifactSmokeGate = {
    readonly verify: (input: PublishedArtifactSmokeGateInput) => Promise<void>;
};

export type ExecutableTarget = {
    readonly name: string;
    readonly targetFilePath: string;
};

type SmokeTargets = {
    readonly runtimeExports: readonly RuntimeExportTarget[];
    readonly executables: readonly ExecutableTarget[];
};

type StagedPackage = {
    readonly bundle: PublishedPackageWithManifest;
    readonly files: readonly FileDescription[];
};

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

function normalizeArtifactPath(filePath: string): string {
    return path.posix.normalize(bundleRelativePath(filePath).split(path.sep).join(path.posix.sep));
}

function stripLeadingDotSlash(filePath: string): string {
    return filePath.startsWith('./') ? filePath.slice('./'.length) : filePath;
}

function exportSpecifier(packageName: string, exportPath: string): string {
    return exportPath === '.' ? packageName : `${packageName}/${stripLeadingDotSlash(exportPath)}`;
}

function isPublicExportPath(exportPath: string): boolean {
    return exportPath === '.' || exportPath.startsWith('./');
}

function isRuntimeImportTarget(target: string): boolean {
    return isRuntimeCodeTargetPath(normalizeArtifactPath(target));
}

function runtimeStringTarget(target: unknown): string | undefined {
    if (typeof target !== 'string') {
        return undefined;
    }
    const normalizedTarget = normalizeArtifactPath(stripLeadingDotSlash(target));
    return isRuntimeImportTarget(normalizedTarget) ? normalizedTarget : undefined;
}

function runtimeTargetFromConditionalExport(exportValue: Readonly<Record<string, unknown>>): string | undefined {
    return runtimeStringTarget(exportValue.import) ?? runtimeStringTarget(exportValue.default);
}

function runtimeTargetFromExportValue(exportValue: unknown): string | undefined {
    if (typeof exportValue === 'string') {
        return runtimeStringTarget(exportValue);
    }
    return isRecord(exportValue) ? runtimeTargetFromConditionalExport(exportValue) : undefined;
}

function runtimeExportsFromRootConditions(
    packageName: string,
    exportsField: Readonly<Record<string, unknown>>
): readonly RuntimeExportTarget[] {
    const rootTarget = runtimeTargetFromExportValue(exportsField);
    return rootTarget === undefined
        ? []
        : [ { specifier: packageName, targetFilePath: normalizeArtifactPath(rootTarget) } ];
}

function runtimeExportsFromExportMap(
    packageName: string,
    exportsField: Readonly<Record<string, unknown>>
): readonly RuntimeExportTarget[] {
    return Object.entries(exportsField).flatMap(function ([ exportPath, exportValue ]): readonly RuntimeExportTarget[] {
        if (!isPublicExportPath(exportPath) || exportPath === `./${packageManifestFilePath}`) {
            return [];
        }
        const targetFilePath = runtimeTargetFromExportValue(exportValue);
        return targetFilePath === undefined
            ? []
            : [
                {
                    specifier: exportSpecifier(packageName, exportPath),
                    targetFilePath: normalizeArtifactPath(targetFilePath)
                }
            ];
    });
}

export function runtimeExportsFromExportsField(
    packageName: string,
    exportsField: unknown
): readonly RuntimeExportTarget[] {
    if (typeof exportsField === 'string') {
        const targetFilePath = runtimeStringTarget(exportsField);
        return targetFilePath === undefined ? [] : [ { specifier: packageName, targetFilePath } ];
    }
    if (!isRecord(exportsField)) {
        return [];
    }
    return Object.keys(exportsField).some(isPublicExportPath)
        ? runtimeExportsFromExportMap(packageName, exportsField)
        : runtimeExportsFromRootConditions(packageName, exportsField);
}

function executableTargets(
    executableField: Exclude<ExecutableField, string> | undefined
): readonly ExecutableTarget[] {
    if (executableField === undefined) {
        return [];
    }
    return Object.entries(executableField).map(function ([ name, target ]) {
        return { name, targetFilePath: normalizeArtifactPath(target) };
    });
}

export function executableTargetsFromExecutableField(
    packageName: string,
    executableField: ExecutableField | undefined
): readonly ExecutableTarget[] {
    if (typeof executableField === 'string') {
        return [ { name: packageName, targetFilePath: normalizeArtifactPath(executableField) } ];
    }
    return executableTargets(executableField);
}

function smokeTargets(bundle: PublishedPackageWithManifest): SmokeTargets {
    return {
        runtimeExports: runtimeExportsFromExportsField(bundle.name, bundle.exportsField),
        executables: executableTargets(bundle.executableField)
    };
}

function artifactTargetPaths(files: readonly FileDescription[]): ReadonlySet<string> {
    return new Set(files.map(function (file) {
        return normalizeArtifactPath(file.filePath);
    }));
}

function collectTargetIssues(
    packageName: string,
    targetPaths: ReadonlySet<string>,
    targets: SmokeTargets
): readonly string[] {
    return [
        ...targets.runtimeExports.flatMap(function (target): readonly string[] {
            return targetPaths.has(target.targetFilePath)
                ? []
                : [
                    `Package "${packageName}" export "${target.specifier}" points to missing artifact target ` +
                    `"${target.targetFilePath}"`
                ];
        }),
        ...targets.executables.flatMap(function (target): readonly string[] {
            return targetPaths.has(target.targetFilePath)
                ? []
                : [
                    `Package "${packageName}" bin "${target.name}" points to missing artifact target ` +
                    `"${target.targetFilePath}"`
                ];
        })
    ];
}

function declaredDependencyNames(bundle: PublishedPackageWithManifest): ReadonlySet<string> {
    return new Set([
        ...Object.keys(bundle.packageManifest.dependencies ?? {}),
        ...Object.keys(bundle.packageManifest.peerDependencies ?? {})
    ]);
}

function installedDependencySourcePath(repositoryFolder: string, packageName: string): string {
    return path.join(repositoryFolder, installedDependenciesFolderName, packageName);
}

function inputFileDependencySearchFolders(repositoryFolder: string, inputFilePath: string): readonly string[] {
    const rootFolder = path.parse(inputFilePath).root;
    const normalizedRepositoryFolder = path.normalize(repositoryFolder);
    const folders: string[] = [];
    for (
        let currentFolder = path.dirname(inputFilePath);
        currentFolder !== rootFolder;
        currentFolder = path.dirname(currentFolder)
    ) {
        if (currentFolder === normalizedRepositoryFolder) {
            break;
        }
        folders.push(currentFolder);
    }
    return folders;
}

function bundleDependencySearchFolders(
    repositoryFolder: string,
    bundle: PublishedPackageWithManifest
): readonly string[] {
    return bundle.contents.flatMap(function (resource) {
        return inputFileDependencySearchFolders(repositoryFolder, resource.fileDescription.inputFilePath);
    });
}

function dependencySourcePathCandidates(
    repositoryFolder: string,
    bundles: readonly PublishedPackageWithManifest[],
    packageName: string
): readonly string[] {
    const candidatePaths = [
        installedDependencySourcePath(repositoryFolder, packageName),
        ...bundles.flatMap(function (bundle) {
            return bundleDependencySearchFolders(repositoryFolder, bundle).map(function (folderPath) {
                return path.join(folderPath, installedDependenciesFolderName, packageName);
            });
        })
    ];
    return Array.from(
        new Set(candidatePaths.map(function (candidatePath) {
            return path.normalize(candidatePath);
        }))
    );
}

function installedDependencyDisplayPath(packageName: string): string {
    return path.posix.join(installedDependenciesFolderName, packageName);
}

function stagedPackageNames(input: PublishedArtifactSmokeGateInput): ReadonlySet<string> {
    return new Set([
        input.bundle.name,
        ...input.dependencyBundles.map(function (bundle) {
            return bundle.name;
        })
    ]);
}

function unstagedDependencyNames(
    bundle: PublishedPackageWithManifest,
    stagedNames: ReadonlySet<string>
): readonly string[] {
    return Array.from(declaredDependencyNames(bundle)).filter(function (dependencyName) {
        return !stagedNames.has(dependencyName);
    });
}

function unlinkedDependencyNames(
    bundle: PublishedPackageWithManifest,
    stagedNames: ReadonlySet<string>,
    linkedNames: ReadonlySet<string>
): readonly string[] {
    return unstagedDependencyNames(bundle, stagedNames).filter(function (dependencyName) {
        return !linkedNames.has(dependencyName);
    });
}

async function findInstalledDependencySourcePath(
    dependencies: PublishedArtifactSmokeGateDependencies,
    bundles: readonly PublishedPackageWithManifest[],
    packageName: string
): Promise<string | undefined> {
    const repositoryPath = installedDependencySourcePath(dependencies.repositoryFolder, packageName);
    const repositoryReadability = await dependencies.fileManager.checkReadability(repositoryPath);
    if (repositoryReadability.isReadable) {
        return repositoryPath;
    }
    const fallbackPaths = dependencySourcePathCandidates(dependencies.repositoryFolder, bundles, packageName).slice(1);
    for (const sourcePath of fallbackPaths) {
        const readability = await dependencies.fileManager.checkReadability(sourcePath);
        if (readability.isReadable) {
            return sourcePath;
        }
    }
    return undefined;
}

async function collectMissingInstalledDependencyIssues(
    dependencies: PublishedArtifactSmokeGateDependencies,
    bundles: readonly PublishedPackageWithManifest[],
    stagedNames: ReadonlySet<string>
): Promise<readonly string[]> {
    const issues: string[] = [];
    for (const bundle of bundles) {
        for (const dependencyName of unstagedDependencyNames(bundle, stagedNames)) {
            const sourcePath = await findInstalledDependencySourcePath(dependencies, bundles, dependencyName);
            if (sourcePath === undefined) {
                issues.push(
                    [
                        `Package "${bundle.name}" dependency "${dependencyName}" is not installed at`,
                        `"${installedDependencyDisplayPath(dependencyName)}"`
                    ]
                        .join(' ')
                );
            }
        }
    }
    return issues;
}

function packageFolderPath(temporaryFolder: string, packageName: string): string {
    return path.join(temporaryFolder, installedDependenciesFolderName, packageName);
}

async function linkInstalledDependencies(
    dependencies: PublishedArtifactSmokeGateDependencies,
    bundles: readonly PublishedPackageWithManifest[],
    temporaryFolder: string,
    stagedNames: ReadonlySet<string>
): Promise<void> {
    const linkedNames = new Set<string>();
    for (const bundle of bundles) {
        for (const dependencyName of unlinkedDependencyNames(bundle, stagedNames, linkedNames)) {
            const sourcePath = await findInstalledDependencySourcePath(dependencies, bundles, dependencyName) ??
                installedDependencySourcePath(dependencies.repositoryFolder, dependencyName);
            await dependencies.linkDirectory(
                sourcePath,
                packageFolderPath(temporaryFolder, dependencyName),
                dependencies.dependencyLinkType
            );
            linkedNames.add(dependencyName);
        }
    }
}

function createPublishedArtifactSmokeError(packageName: string, issues: readonly string[]): Error {
    return new Error(`Package "${packageName}" published artifact smoke check failed:\n${
        issues
            .map(function (issue) {
                return `- ${issue}`;
            })
            .join('\n')
    }`);
}

async function writePackageFiles(
    dependencies: PublishedArtifactSmokeGateDependencies,
    temporaryFolder: string,
    stagedPackage: StagedPackage
): Promise<void> {
    const packageFolder = packageFolderPath(temporaryFolder, stagedPackage.bundle.name);
    const writes = await pMapSettled(stagedPackage.files, async function (file) {
        const targetPath = path.join(packageFolder, normalizeArtifactPath(file.filePath));
        await dependencies.fileManager.writeFile(targetPath, file.content);
        if (file.isExecutable) {
            await dependencies.fileManager.setExecutable(targetPath, true);
        }
    }, { concurrency: maximumConcurrentArtifactWrites });
    const failure = writes.find(function (write) {
        return write.status === 'rejected';
    });
    if (failure !== undefined) {
        throw failure.reason;
    }
}

async function verifyRuntimeExportsInTemporaryFolder(
    dependencies: PublishedArtifactSmokeGateDependencies,
    input: PublishedArtifactSmokeGateInput,
    temporaryFolder: string,
    currentPackageFiles: readonly FileDescription[]
): Promise<void> {
    await writePackageFiles(dependencies, temporaryFolder, { bundle: input.bundle, files: currentPackageFiles });
    for (const bundle of input.dependencyBundles) {
        await writePackageFiles(dependencies, temporaryFolder, {
            bundle,
            files: dependencies.collectContents(bundle, undefined, [])
        });
    }
    await linkInstalledDependencies(
        dependencies,
        [ input.bundle, ...input.dependencyBundles ],
        temporaryFolder,
        stagedPackageNames(input)
    );
    const probeIssues = await collectProbeIssues(
        dependencies,
        input.bundle.name,
        temporaryFolder,
        smokeTargets(input.bundle).runtimeExports
    );
    if (probeIssues.length > 0) {
        throw createPublishedArtifactSmokeError(input.bundle.name, probeIssues);
    }
}

async function writeStagedPackages(
    dependencies: PublishedArtifactSmokeGateDependencies,
    input: PublishedArtifactSmokeGateInput,
    currentPackageFiles: readonly FileDescription[]
): Promise<void> {
    const temporaryFolder = await dependencies.createTemporaryFolder('packtory-smoke-');
    try {
        await verifyRuntimeExportsInTemporaryFolder(dependencies, input, temporaryFolder, currentPackageFiles);
    } finally {
        await dependencies.removeFolder(temporaryFolder);
    }
}

function collectInvariantIssues(
    input: PublishedArtifactSmokeGateInput,
    createProject: PublishedArtifactSmokeGateDependencies['createProject']
): readonly string[] {
    return collectDeadCodeEliminationOutputIssues([ input.analyzedBundle ], createProject).map(function (issue) {
        return `Dead code elimination output invariant failed: ${issue}`;
    });
}

export function createPublishedArtifactSmokeGate(
    dependencies: PublishedArtifactSmokeGateDependencies
): PublishedArtifactSmokeGate {
    async function verify(input: PublishedArtifactSmokeGateInput): Promise<void> {
        const files = dependencies.collectContents(input.bundle, undefined, input.extraFiles);
        const targets = smokeTargets(input.bundle);
        const stagedNames = stagedPackageNames(input);
        const issues = [
            ...collectInvariantIssues(input, dependencies.createProject),
            ...collectTargetIssues(input.bundle.name, artifactTargetPaths(files), targets),
            ...await collectMissingInstalledDependencyIssues(
                dependencies,
                [ input.bundle, ...input.dependencyBundles ],
                stagedNames
            )
        ];

        if (issues.length > 0) {
            throw createPublishedArtifactSmokeError(input.bundle.name, issues);
        }

        if (targets.runtimeExports.length > 0) {
            await writeStagedPackages(dependencies, input, files);
        }
    }

    return { verify };
}
