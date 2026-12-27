import { Result } from 'true-myth';
import { hasAtLeast, omit } from 'remeda';
import type { FileDescription } from '../file-manager/file-description.ts';
import { serializePackageManifest } from '../version-manager/manifest/serialize.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import {
    vendorMaterializerFailureType,
    type VendorMaterializer,
    type VendorMaterializationSession,
    type VendorMaterializerFailure,
    type MaterializedExternals
} from '../vendor-materializer/vendor-materializer.ts';
import type { VendorEntry } from '../vendor-materializer/vendor-entry.ts';
import {
    buildVersionedBundle,
    collectBundleDependencies,
    type BundleDependencyClosure,
    type PackVersionManager
} from './pack-bundle-dependencies.ts';
import { packPackageFailureType, type PackPackageFailure, type UnsatisfiedPeerDependency } from './packtory-results.ts';
import type { ResolvedPackage } from './resolved-package.ts';

export type ArtifactDependencies = {
    readonly versionManager: PackVersionManager;
    readonly vendorMaterializer: VendorMaterializationSession;
};

export type BatchArtifactDependencies = Pick<ArtifactDependencies, 'versionManager'> & {
    readonly vendorMaterializer: Pick<VendorMaterializer, 'createSession'>;
};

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

export type PreparedArtifact = {
    readonly bundle: VersionedBundleWithManifest;
    readonly vendorEntries: readonly VendorEntry[];
    readonly extraFiles: readonly FileDescription[];
};

type PrepareArtifactOptions = {
    readonly vendorDependencies: boolean;
    readonly version: string;
};

export async function prepareArtifact(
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
