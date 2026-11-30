import { Result } from 'true-myth';
import { describeArtifactEntries } from '../artifacts/artifacts-builder.ts';
import type { ArtifactEntry } from '../progress/progress-broadcaster.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import { collectPublicModuleUsage } from '../package-surface/public-module-usage.ts';
import type { VersionManager } from '../version-manager/manager.ts';
import {
    packPackageFailureType,
    type PackageTreeResult,
    type ProgressBroadcaster,
    type ResolveAndLinkFailure
} from './packtory-results.ts';
import { resolvedPackagesByName, type ResolvedPackage } from './resolved-package.ts';

type ResolveAndLinkAllValidated = (
    configuration: ValidConfigurationWithoutRegistryResult
) => Promise<Result<readonly ResolvedPackage[], ResolveAndLinkFailure>>;

type PackageTreeDependencies = {
    readonly progressBroadcaster: ProgressBroadcaster;
    readonly versionManager: Pick<VersionManager, 'addVersion'>;
};

function versionedDependenciesForTree(
    dependencies: readonly { readonly name: string; }[],
    version: string
): readonly { readonly name: string; readonly version: string; }[] {
    return dependencies.map(function (dependency) {
        return { name: dependency.name, version };
    });
}

function inspectTreePackage(
    dependencies: PackageTreeDependencies,
    target: ResolvedPackage,
    publicModuleUsage: ReadonlyMap<string, ReadonlySet<string>>
): readonly ArtifactEntry[] {
    const version = '0.0.0';
    const { analyzedBundle, resolveOptions } = target;
    const substitutionPublicModuleSourcePaths = publicModuleUsage.get(target.resolveOptions.name);
    const versionedBundle = dependencies.versionManager.addVersion({
        bundle: analyzedBundle,
        version,
        mainPackageManifest: resolveOptions.mainPackageManifest,
        bundleDependencies: versionedDependenciesForTree(resolveOptions.bundleDependencies, version),
        bundlePeerDependencies: versionedDependenciesForTree(resolveOptions.bundlePeerDependencies, version),
        additionalPackageManifestAttributes: resolveOptions.additionalPackageManifestAttributes,
        allowMutableSpecifiers: resolveOptions.allowMutableSpecifiers,
        substitutionPublicModuleSourcePaths
    });
    const entries = describeArtifactEntries(versionedBundle, undefined, []);
    const { provider } = dependencies.progressBroadcaster;
    if (provider.hasSubscribers('artifactsCollected')) {
        provider.emit('artifactsCollected', { packageName: target.resolveOptions.name, entries });
    }
    return entries;
}

export function createInspectPackageTreeValidated(
    dependencies: PackageTreeDependencies
): (
    validated: ValidConfigurationWithoutRegistryResult,
    packageName: string,
    resolveAndLinkAllValidated: ResolveAndLinkAllValidated
) => Promise<PackageTreeResult> {
    return async function inspectPackageTreeValidated(
        validated,
        packageName,
        resolveAndLinkAllValidated
    ) {
        const resolved = await resolveAndLinkAllValidated(validated);
        if (resolved.isErr) {
            return Result.err(resolved.error);
        }

        const packagesByName = resolvedPackagesByName(resolved.value);
        const target = packagesByName.get(packageName);
        if (target === undefined) {
            return Result.err({ type: packPackageFailureType.packageNotFound, packageName });
        }

        const entries = inspectTreePackage(
            dependencies,
            target,
            collectPublicModuleUsage(resolved.value.map(function (resolvedPackage) {
                return resolvedPackage.analyzedBundle;
            }))
        );
        return Result.ok({ packageName, entries });
    };
}
