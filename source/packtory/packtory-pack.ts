/* eslint-disable import/max-dependencies -- the pack orchestrator wires resolve+link, version manager, vendor materializer, file checks, and pack emitter */
import { Result } from 'true-myth';
import { groupBy, hasAtLeast, omit } from 'remeda';
import { bundledInstalledDependencyPath } from '../common/package-layout.ts';
import { collectPublicModuleUsage } from '../package-surface/public-module-usage.ts';
import type { FileDescription } from '../file-manager/file-description.ts';
import type { FileManager } from '../file-manager/file-manager.ts';
import type { PackEmitter, PackFormat } from '../pack-emitter/pack-emitter.ts';
import type { VersionManager } from '../version-manager/manager.ts';
import { serializePackageManifest } from '../version-manager/manifest/serialize.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import {
    vendorMaterializerFailureType,
    type VendorMaterializer,
    type VendorMaterializationSession,
    type VendorMaterializerFailure,
    type ExternalDependencySource,
    type MaterializedExternals
} from '../vendor-materializer/vendor-materializer.ts';
import type { VendorEntry } from '../vendor-materializer/vendor-entry.ts';
import { resolvedPackagesByName, type ResolvedPackage } from './resolved-package.ts';
import type { InternalResolveAndLinkFailure } from './packtory-resolve.ts';
import { preflightBatchOutputs, preflightSingleOutput, type BatchOutputTarget } from './pack-output-preflight.ts';
import {
    packPackageFailureType,
    type PackAllSuccess,
    type PackPackageFailure,
    type UnsatisfiedPeerDependency
} from './packtory-results.ts';

export type PackOptions = {
    readonly packageName: string;
    readonly format: PackFormat;
    readonly outputPath: string;
    readonly version: string;
    readonly vendorDependencies: boolean;
};

export type PackAllOptions = {
    readonly outputPath: string;
    readonly version: string;
    readonly vendorDependencies: boolean;
};

export type InternalPackFailure = InternalResolveAndLinkFailure | PackPackageFailure;

type ResolveAndLinkAllValidated = (
    configuration: ValidConfigurationWithoutRegistryResult
) => Promise<Result<readonly ResolvedPackage[], InternalResolveAndLinkFailure>>;

type PackVersionManager = Pick<VersionManager, 'addVersion'>;

type PackDependencies = {
    readonly versionManager: PackVersionManager;
    readonly packEmitter: PackEmitter;
    readonly fileManager: Pick<FileManager, 'checkDirectory' | 'checkReadability'>;
};

type ArtifactDependencies = Pick<PackDependencies, 'versionManager'> & {
    readonly vendorMaterializer: VendorMaterializationSession;
};

export type SinglePackagePackDependencies = ArtifactDependencies & PackDependencies;

export type BatchPackDependencies = PackDependencies & {
    readonly vendorMaterializer: Pick<VendorMaterializer, 'createSession'>;
};

type VersionedDependency = {
    readonly name: string;
    readonly version: string;
};

function versionedDependenciesForPack(
    dependencies: readonly { readonly name: string; }[],
    version: string
): readonly VersionedDependency[] {
    return dependencies.map(function (dependency) {
        return { name: dependency.name, version };
    });
}

function buildVersionedBundle(
    versionManager: PackVersionManager,
    target: ResolvedPackage,
    version: string,
    resolvedPackages: readonly ResolvedPackage[]
): VersionedBundleWithManifest {
    return versionManager.addVersion({
        bundle: target.analyzedBundle,
        version,
        mainPackageManifest: target.resolveOptions.mainPackageManifest,
        bundleDependencies: versionedDependenciesForPack(target.resolveOptions.bundleDependencies, version),
        bundlePeerDependencies: versionedDependenciesForPack(target.resolveOptions.bundlePeerDependencies, version),
        additionalPackageManifestAttributes: target.resolveOptions.additionalPackageManifestAttributes,
        allowMutableSpecifiers: target.resolveOptions.allowMutableSpecifiers,
        substitutionPublicModuleSourcePaths: collectPublicModuleUsage(resolvedPackages.map(function (entry) {
            return entry.analyzedBundle;
        }))
            .get(target.resolveOptions.name)
    });
}

type BundleDependencyClosure = {
    readonly extraFiles: readonly FileDescription[];
    readonly packageNames: ReadonlySet<string>;
    readonly peerRequirements: ReadonlyMap<string, readonly string[]>;
    readonly externalDependencySources: readonly ExternalDependencySource[];
};

function externalDependencySourcesFor(packages: readonly ResolvedPackage[]): readonly ExternalDependencySource[] {
    const packagesBySourcesFolder = groupBy(packages, function (resolvedPackage) {
        return resolvedPackage.resolveOptions.sourcesFolder;
    });
    return Object.entries(packagesBySourcesFolder).map(function ([ projectFolder, sourcePackages ]) {
        const dependencyNames = sourcePackages.flatMap(function (resolvedPackage) {
            return Array.from(resolvedPackage.analyzedBundle.externalDependencies.keys());
        });
        return { projectFolder, initialDependencyNames: Array.from(new Set(dependencyNames)) };
    });
}

function collectBundleDependencies(
    target: ResolvedPackage,
    resolvedPackages: readonly ResolvedPackage[],
    versionManager: PackVersionManager,
    fallbackVersion: string
): BundleDependencyClosure {
    const resolvedByName = resolvedPackagesByName(resolvedPackages);
    const extraFiles: FileDescription[] = [];
    const closure = {
        extraFiles,
        packageNames: new Set<string>(),
        peerRequirements: new Map<string, readonly string[]>(),
        packages: [ target ],
        pendingDependencyNames: new Set(target.analyzedBundle.linkedBundleDependencies.keys())
    };

    function appendBundleDependency(resolvedPackage: ResolvedPackage): void {
        const versioned = buildVersionedBundle(versionManager, resolvedPackage, fallbackVersion, resolvedPackages);
        closure.packageNames.add(resolvedPackage.resolveOptions.name);
        closure.extraFiles.push({
            filePath: bundledInstalledDependencyPath(versioned.name, versioned.manifestFile.filePath),
            content: versioned.manifestFile.content,
            isExecutable: versioned.manifestFile.isExecutable
        });
        for (const entry of versioned.contents) {
            if (!entry.isGeneratedManifest) {
                closure.extraFiles.push({
                    filePath: bundledInstalledDependencyPath(versioned.name, entry.fileDescription.targetFilePath),
                    content: entry.fileDescription.content,
                    isExecutable: entry.fileDescription.isExecutable
                });
            }
        }
        closure.peerRequirements.set(resolvedPackage.resolveOptions.name, Object.keys(versioned.peerDependencies));
        closure.packages.push(resolvedPackage);
        for (const name of resolvedPackage.analyzedBundle.linkedBundleDependencies.keys()) {
            closure.pendingDependencyNames.add(name);
        }
    }

    closure.pendingDependencyNames.forEach(function (dependencyName) {
        const resolvedPackage = resolvedByName.get(dependencyName);
        if (resolvedPackage !== undefined) {
            appendBundleDependency(resolvedPackage);
        }
    });

    return {
        extraFiles: closure.extraFiles,
        packageNames: closure.packageNames,
        peerRequirements: closure.peerRequirements,
        externalDependencySources: externalDependencySourcesFor(closure.packages)
    };
}

type VendoredInputs = {
    readonly target: ResolvedPackage;
    readonly resolved: readonly ResolvedPackage[];
    readonly built: VersionedBundleWithManifest;
    readonly version: string;
};

function mapMaterializerFailure(packageName: string, error: VendorMaterializerFailure): PackPackageFailure {
    if (error.type === vendorMaterializerFailureType.dependencyNotFound) {
        return {
            type: packPackageFailureType.vendorDependencyNotFound,
            packageName,
            sourcePackageName: error.sourcePackageName,
            dependencyName: error.dependencyName
        };
    }

    if (error.type === vendorMaterializerFailureType.symlinkTargetOutsidePackage) {
        return {
            type: packPackageFailureType.vendorSymlinkTargetOutsidePackage,
            packageName,
            vendoredPackageName: error.packageName,
            entryRelativePath: error.entryRelativePath,
            resolvedTargetPath: error.resolvedTargetPath
        };
    }

    return {
        type: packPackageFailureType.vendorInvalidDependencyName,
        packageName,
        sourcePackageName: error.sourcePackageName,
        invalidDependencyName: error.invalidDependencyName
    };
}

function buildUnsatisfiedPeers(
    peerRequirements: ReadonlyMap<string, readonly string[]>,
    closurePackageNames: ReadonlySet<string>
): readonly UnsatisfiedPeerDependency[] {
    const unsatisfiedPeers: UnsatisfiedPeerDependency[] = [];

    for (const [ packageName, peers ] of peerRequirements) {
        for (const peer of peers) {
            if (!closurePackageNames.has(peer)) {
                unsatisfiedPeers.push({ packageName, peer });
            }
        }
    }

    return unsatisfiedPeers;
}

function unsatisfiedPeersForVendoredClosure(
    bundleClosure: BundleDependencyClosure,
    built: VersionedBundleWithManifest,
    target: ResolvedPackage,
    materializedExternals: MaterializedExternals
): readonly UnsatisfiedPeerDependency[] {
    const closurePackageNames = new Set<string>([
        built.name,
        ...Object.keys(built.peerDependencies),
        ...Object.keys(target.resolveOptions.mainPackageManifest.peerDependencies ?? {}),
        ...bundleClosure.packageNames,
        ...materializedExternals.packageNames
    ]);
    const allPeerRequirements = new Map<string, readonly string[]>([
        ...bundleClosure.peerRequirements,
        ...materializedExternals.peerRequirements
    ]);

    return buildUnsatisfiedPeers(allPeerRequirements, closurePackageNames);
}

function slimManifestForVendoredArtifact(bundle: VersionedBundleWithManifest): VersionedBundleWithManifest {
    const packageManifest = omit(bundle.packageManifest, [ 'dependencies' ]);
    return {
        ...bundle,
        packageManifest,
        manifestFile: { ...bundle.manifestFile, content: serializePackageManifest(packageManifest) }
    };
}

function prepareVendoredArtifactSuccess(
    built: VersionedBundleWithManifest,
    bundleClosure: BundleDependencyClosure,
    materializedExternals: MaterializedExternals
): Result<PreparedArtifact, PackPackageFailure> {
    return Result.ok({
        bundle: slimManifestForVendoredArtifact(built),
        vendorEntries: materializedExternals.entries,
        extraFiles: bundleClosure.extraFiles
    });
}

async function prepareVendoredArtifact(
    dependencies: ArtifactDependencies,
    inputs: VendoredInputs
): Promise<Result<PreparedArtifact, PackPackageFailure>> {
    const { target, resolved, built, version } = inputs;
    const bundleClosure = collectBundleDependencies(target, resolved, dependencies.versionManager, version);
    const materializationResult = await dependencies.vendorMaterializer.materializeExternals({
        dependencySources: bundleClosure.externalDependencySources
    });
    if (materializationResult.isErr) {
        return Result.err(mapMaterializerFailure(target.resolveOptions.name, materializationResult.error));
    }

    const materializedExternals = materializationResult.value;
    const unsatisfiedPeers = unsatisfiedPeersForVendoredClosure(bundleClosure, built, target, materializedExternals);
    if (hasAtLeast(unsatisfiedPeers, 1)) {
        return Result.err({
            type: packPackageFailureType.peerDependenciesUnsatisfied,
            packageName: target.resolveOptions.name,
            items: unsatisfiedPeers
        });
    }

    return prepareVendoredArtifactSuccess(built, bundleClosure, materializedExternals);
}

type PreparedArtifact = {
    readonly bundle: VersionedBundleWithManifest;
    readonly vendorEntries: readonly VendorEntry[];
    readonly extraFiles: readonly FileDescription[];
};

type PreparedPackageArtifact = PreparedArtifact & {
    readonly outputPath: string;
};
type PrepareArtifactOptions = Pick<PackOptions, 'packageName' | 'vendorDependencies' | 'version'>;

async function prepareArtifact(
    dependencies: ArtifactDependencies,
    target: ResolvedPackage,
    resolved: readonly ResolvedPackage[],
    options: PrepareArtifactOptions
): Promise<Result<PreparedArtifact, PackPackageFailure>> {
    const built = buildVersionedBundle(dependencies.versionManager, target, options.version, resolved);

    if (options.vendorDependencies) {
        return await prepareVendoredArtifact(dependencies, {
            target,
            resolved,
            built,
            version: options.version
        });
    }

    if (target.resolveOptions.bundleDependencies.length > 0) {
        return Result.err({
            type: packPackageFailureType.bundleDependenciesUnsupported,
            packageName: target.resolveOptions.name
        });
    }

    return Result.ok({ bundle: built, vendorEntries: [], extraFiles: [] });
}

async function emitPreparedArtifact(
    dependencies: PackDependencies,
    artifact: PreparedArtifact,
    options: PackOptions
): Promise<void> {
    await dependencies.packEmitter.pack({
        bundle: artifact.bundle,
        format: options.format,
        outputPath: options.outputPath,
        vendorEntries: artifact.vendorEntries,
        extraFiles: artifact.extraFiles
    });
}

function targetByPackageName(
    resolved: readonly ResolvedPackage[],
    packageName: string
): Result<ResolvedPackage, PackPackageFailure> {
    const target = resolved.find(function (resolvedPackage) {
        return resolvedPackage.resolveOptions.name === packageName;
    });
    if (target === undefined) {
        return Result.err({ type: packPackageFailureType.packageNotFound, packageName });
    }

    return Result.ok(target);
}

async function prepareSinglePackageArtifact(
    dependencies: SinglePackagePackDependencies,
    target: ResolvedPackage,
    resolved: readonly ResolvedPackage[],
    options: PackOptions
): Promise<Result<PreparedArtifact, PackPackageFailure>> {
    const outputPreflight = await preflightSingleOutput(dependencies, target, options);
    if (outputPreflight.isErr) {
        return Result.err(outputPreflight.error);
    }

    return prepareArtifact(dependencies, target, resolved, options);
}

async function packWithResolved(
    dependencies: SinglePackagePackDependencies,
    resolved: readonly ResolvedPackage[],
    options: PackOptions
): Promise<Result<undefined, InternalPackFailure>> {
    const targetResult = targetByPackageName(resolved, options.packageName);
    if (targetResult.isErr) {
        return Result.err(targetResult.error);
    }

    const preparedResult = await prepareSinglePackageArtifact(dependencies, targetResult.value, resolved, options);
    if (preparedResult.isErr) {
        return Result.err(preparedResult.error);
    }
    await emitPreparedArtifact(dependencies, preparedResult.value, options);
    return Result.ok(undefined);
}

async function prepareBatchArtifacts(
    dependencies: ArtifactDependencies,
    resolved: readonly ResolvedPackage[],
    targets: readonly BatchOutputTarget[],
    options: PackAllOptions
): Promise<Result<readonly PreparedPackageArtifact[], PackPackageFailure>> {
    const prepared: PreparedPackageArtifact[] = [];
    for (const outputTarget of targets) {
        const targetResult = targetByPackageName(resolved, outputTarget.packageName);
        if (targetResult.isErr) {
            return Result.err(targetResult.error);
        }

        const artifactResult = await prepareArtifact(dependencies, targetResult.value, resolved, {
            packageName: outputTarget.packageName,
            version: options.version,
            vendorDependencies: options.vendorDependencies
        });
        if (artifactResult.isErr) {
            return Result.err(artifactResult.error);
        }
        prepared.push({ ...artifactResult.value, outputPath: outputTarget.outputPath });
    }

    return Result.ok(prepared);
}

async function emitPreparedFolders(
    dependencies: PackDependencies,
    prepared: readonly PreparedPackageArtifact[]
): Promise<void> {
    for (const artifact of prepared) {
        await dependencies.packEmitter.pack({
            bundle: artifact.bundle,
            format: 'folder',
            outputPath: artifact.outputPath,
            vendorEntries: artifact.vendorEntries,
            extraFiles: artifact.extraFiles
        });
    }
}

async function packAllWithResolved(
    dependencies: BatchPackDependencies,
    resolved: readonly ResolvedPackage[],
    outputTargets: readonly BatchOutputTarget[],
    options: PackAllOptions
): Promise<Result<PackAllSuccess, InternalPackFailure>> {
    const prepared = await prepareBatchArtifacts(
        {
            ...dependencies,
            vendorMaterializer: dependencies.vendorMaterializer.createSession()
        },
        resolved,
        outputTargets,
        options
    );
    if (prepared.isErr) {
        return Result.err(prepared.error);
    }

    await emitPreparedFolders(dependencies, prepared.value);
    return Result.ok({
        packageNames: outputTargets.map(function (outputTarget) {
            return outputTarget.packageName;
        })
    });
}

export function createRunPackValidated(
    dependencies: SinglePackagePackDependencies
): (
    validated: ValidConfigurationWithoutRegistryResult,
    options: PackOptions,
    resolveAndLinkAllValidated: ResolveAndLinkAllValidated
) => Promise<Result<undefined, InternalPackFailure>> {
    return async function runPackValidated(validated, options, resolveAndLinkAllValidated) {
        const resolveResult = await resolveAndLinkAllValidated(validated);
        if (resolveResult.isErr) {
            return Result.err(resolveResult.error);
        }
        return await packWithResolved(dependencies, resolveResult.value, options);
    };
}

export function createRunPackAllValidated(
    dependencies: BatchPackDependencies
): (
    validated: ValidConfigurationWithoutRegistryResult,
    options: PackAllOptions,
    resolveAndLinkAllValidated: ResolveAndLinkAllValidated
) => Promise<Result<PackAllSuccess, InternalPackFailure>> {
    return async function runPackAllValidated(validated, options, resolveAndLinkAllValidated) {
        const outputTargets = await preflightBatchOutputs(dependencies, validated, options);
        if (outputTargets.isErr) {
            return Result.err(outputTargets.error);
        }

        const resolveResult = await resolveAndLinkAllValidated(validated);
        if (resolveResult.isErr) {
            return Result.err(resolveResult.error);
        }
        return await packAllWithResolved(dependencies, resolveResult.value, outputTargets.value, options);
    };
}
