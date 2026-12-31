import { Result } from 'true-myth';
import type { FileDescription } from '../file-manager/file-description.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import type {
    VendorMaterializer,
    VendorMaterializationSession,
    MaterializedExternals
} from '../vendor-materializer/vendor-materializer.ts';
import { isNonEmpty } from '../common/non-empty.ts';
import {
    collectBundleDependencies,
    type BundleDependencyClosure,
    type PackWorkspace
} from './pack-bundle-dependencies.ts';
import { packPackageFailureType, type PackPackageFailure, type UnsatisfiedPeerDependency } from './packtory-results.ts';
import type { ResolvedPackage } from './resolved-package.ts';
import { slimManifestForVendoredArtifact } from './vendored-manifest.ts';
import { mapMaterializerFailure } from './vendor-materialization-failure.ts';

export type ArtifactDependencies = {
    readonly vendorMaterializer: VendorMaterializationSession;
};

export type BatchArtifactDependencies = {
    readonly vendorMaterializer: Pick<VendorMaterializer, 'createSession'>;
};

type VendoredInputs = {
    readonly target: ResolvedPackage;
    readonly workspace: PackWorkspace;
    readonly built: VersionedBundleWithManifest;
};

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
    const { target, workspace, built } = inputs;
    const bundleClosure = collectBundleDependencies(target, workspace);
    const materializationResult = await dependencies.vendorMaterializer.materializeExternals({
        dependencySources: bundleClosure.externalDependencySources
    });
    if (materializationResult.isErr) {
        return Result.err(mapMaterializerFailure(target.resolveOptions.name, materializationResult.error));
    }

    const materializedExternals = materializationResult.value;
    const unsatisfiedPeers = unsatisfiedPeersForVendoredClosure(bundleClosure, built, target, materializedExternals);
    if (isNonEmpty(unsatisfiedPeers)) {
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
    readonly vendorEntries: MaterializedExternals['entries'];
    readonly extraFiles: readonly FileDescription[];
};

export async function prepareArtifact(
    dependencies: ArtifactDependencies,
    target: ResolvedPackage,
    workspace: PackWorkspace,
    vendorDependencies: boolean
): Promise<Result<PreparedArtifact, PackPackageFailure>> {
    const built = workspace.versionPackage(target);

    if (vendorDependencies) {
        return await prepareVendoredArtifact(dependencies, {
            target,
            workspace,
            built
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
