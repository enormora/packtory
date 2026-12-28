import path from 'node:path';
import { pMapSettled } from 'p-map';
import { installedDependenciesFolderName } from '../../common/package-layout.ts';
import {
    collectDeadCodeEliminationOutputIssues
} from '../../dead-code-eliminator/invariants/output-invariants.ts';
import type { FileDescription } from '../../file-manager/file-description.ts';
import type { PublishedPackageWithManifest } from '../../published-package/published-package.ts';

import {
    executableTargetsFromExecutableField,
    normalizeArtifactPath,
    runtimeExportsFromExportsField,
    type ExecutableTarget,
    type RuntimeExportTarget
} from '../../package-surface/published-artifact-targets.ts';
import { collectProbeIssues, type PublishedArtifactSmokeGateDependencies } from './published-artifact-smoke-probe.ts';
import type { PublishedArtifactSmokeGate, PublishedArtifactSmokeGateInput } from '../package-publication-options.ts';

const maximumConcurrentArtifactWrites = 16;

type SmokeTargets = {
    readonly runtimeExports: readonly RuntimeExportTarget[];
    readonly executables: readonly ExecutableTarget[];
};

type StagedPackage = {
    readonly bundle: PublishedPackageWithManifest;
    readonly files: readonly FileDescription[];
};

function smokeTargets(bundle: PublishedPackageWithManifest): SmokeTargets {
    return {
        runtimeExports: runtimeExportsFromExportsField(bundle.name, bundle.exportsField),
        executables: executableTargetsFromExecutableField(bundle.name, bundle.executableField)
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

function sourceFileParentFolders(inputFilePath: string, boundary: string): readonly string[] {
    let folder = path.dirname(inputFilePath);
    const candidates = Iterator.from(inputFilePath).map(function () {
        const candidate = folder;
        folder = path.dirname(folder);
        return { candidate, parent: folder };
    });
    const parents: string[] = [];
    for (const { candidate, parent } of candidates) {
        if (candidate === boundary || candidate === parent) {
            break;
        }
        parents.push(candidate);
    }
    return parents;
}

function sourceDependencyPaths(
    repositoryFolder: string,
    bundles: readonly PublishedPackageWithManifest[],
    packageName: string
): ReadonlySet<string> {
    const boundary = path.normalize(repositoryFolder);
    const resources = bundles.flatMap(function (bundle) {
        return bundle.contents;
    });
    const folders = resources.flatMap(function (resource) {
        return sourceFileParentFolders(resource.fileDescription.inputFilePath, boundary);
    });
    return new Set(folders.map(function (folder) {
        return path.join(folder, installedDependenciesFolderName, packageName);
    }));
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

async function findInstalledDependencySourcePath(
    dependencies: PublishedArtifactSmokeGateDependencies,
    bundles: readonly PublishedPackageWithManifest[],
    packageName: string
): Promise<string | undefined> {
    const { repositoryFolder, fileManager } = dependencies;
    const repositoryPath = path.join(repositoryFolder, installedDependenciesFolderName, packageName);
    const repositoryReadability = await fileManager.checkReadability(repositoryPath);
    if (repositoryReadability.isReadable) {
        return repositoryPath;
    }
    for (const sourcePath of sourceDependencyPaths(repositoryFolder, bundles, packageName)) {
        const readability = await fileManager.checkReadability(sourcePath);
        if (readability.isReadable) {
            return sourcePath;
        }
    }
    return undefined;
}

type DependencyStaging = {
    readonly paths: ReadonlyMap<string, string>;
    readonly issues: readonly string[];
};

function missingDependencyIssue(bundle: PublishedPackageWithManifest, dependencyName: string): string {
    return [
        `Package "${bundle.name}" dependency "${dependencyName}" is not installed at`,
        `"${installedDependencyDisplayPath(dependencyName)}"`
    ]
        .join(' ');
}

async function resolveDependenciesForStaging(
    dependencies: PublishedArtifactSmokeGateDependencies,
    bundles: readonly PublishedPackageWithManifest[],
    stagedNames: ReadonlySet<string>
): Promise<DependencyStaging> {
    const paths = new Map<string, string>();
    const issues: string[] = [];
    for (const bundle of bundles) {
        const names = unstagedDependencyNames(bundle, stagedNames).filter(function (name) {
            return !paths.has(name);
        });
        for (const name of names) {
            const sourcePath = await findInstalledDependencySourcePath(dependencies, bundles, name);
            if (sourcePath === undefined) {
                issues.push(missingDependencyIssue(bundle, name));
            } else {
                paths.set(name, sourcePath);
            }
        }
    }
    return { paths, issues };
}

function packageFolderPath(temporaryFolder: string, packageName: string): string {
    return path.join(temporaryFolder, installedDependenciesFolderName, packageName);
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

type ArtifactStaging = {
    readonly files: readonly FileDescription[];
    readonly dependencyPaths: ReadonlyMap<string, string>;
    readonly runtimeExports: readonly RuntimeExportTarget[];
};

async function verifyRuntimeExportsInTemporaryFolder(
    dependencies: PublishedArtifactSmokeGateDependencies,
    input: PublishedArtifactSmokeGateInput,
    temporaryFolder: string,
    staging: ArtifactStaging
): Promise<void> {
    await writePackageFiles(dependencies, temporaryFolder, { bundle: input.bundle, files: staging.files });
    for (const bundle of input.dependencyBundles) {
        await writePackageFiles(dependencies, temporaryFolder, {
            bundle,
            files: dependencies.collectContents(bundle, undefined, [])
        });
    }
    for (const [ name, sourcePath ] of staging.dependencyPaths) {
        await dependencies.linkDirectory(
            sourcePath,
            packageFolderPath(temporaryFolder, name),
            dependencies.dependencyLinkType
        );
    }
    const probeIssues = await collectProbeIssues(
        dependencies,
        input.bundle.name,
        temporaryFolder,
        staging.runtimeExports
    );
    if (probeIssues.length > 0) {
        throw createPublishedArtifactSmokeError(input.bundle.name, probeIssues);
    }
}

async function writeStagedPackages(
    dependencies: PublishedArtifactSmokeGateDependencies,
    input: PublishedArtifactSmokeGateInput,
    staging: ArtifactStaging
): Promise<void> {
    const temporaryFolder = await dependencies.createTemporaryFolder('packtory-smoke-');
    try {
        await verifyRuntimeExportsInTemporaryFolder(dependencies, input, temporaryFolder, staging);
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
        const structuralIssues = [
            ...collectInvariantIssues(input, dependencies.createProject),
            ...collectTargetIssues(input.bundle.name, artifactTargetPaths(files), targets)
        ];
        const externalDependencies = await resolveDependenciesForStaging(
            dependencies,
            [ input.bundle, ...input.dependencyBundles ],
            stagedPackageNames(input)
        );
        const issues = [ ...structuralIssues, ...externalDependencies.issues ];

        if (issues.length > 0) {
            throw createPublishedArtifactSmokeError(input.bundle.name, issues);
        }

        if (targets.runtimeExports.length > 0) {
            await writeStagedPackages(dependencies, input, {
                files,
                dependencyPaths: externalDependencies.paths,
                runtimeExports: targets.runtimeExports
            });
        }
    }

    return { verify };
}
