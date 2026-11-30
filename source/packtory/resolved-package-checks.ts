import { hasAtLeast } from 'remeda';
import { Result } from 'true-myth';
import { errorMessage as checkPackageIssue } from '../common/error-normalization.ts';
import { checksRequirePublishedPackages, type CheckRunner } from '../checks/check-runner.ts';
import type { PacktoryConfigurationWithoutRegistry } from '../configuration/configuration.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import { collectPublicModuleUsage } from '../package-surface/public-module-usage.ts';
import type { VersionManager } from '../version-manager/manager.ts';
import type { CheckError, ResolvedPackage } from './resolved-package.ts';

export type CheckEvaluationDependencies = {
    readonly versionManager: Pick<VersionManager, 'addVersionWithSurface'>;
    readonly runChecks: CheckRunner;
};

type StaticCheckInputs = Pick<
    Parameters<CheckRunner>[0],
    'bundles' | 'packageConfigurations' | 'perPackageSettings'
>;

type PublishedPackagesForChecks = NonNullable<Parameters<CheckRunner>[0]['publishedPackages']>;

const checkManifestVersion = '0.0.0';

function buildPublishedPackagesForChecks(
    dependencies: CheckEvaluationDependencies,
    resolvedPackages: readonly ResolvedPackage[],
    publicModuleUsageByName: ReadonlyMap<string, ReadonlySet<string>>
): PublishedPackagesForChecks {
    return new Map(
        resolvedPackages.map(function (resolvedPackage) {
            const { analyzedBundle, resolveOptions } = resolvedPackage;
            const substitutionPublicModuleSourcePaths = publicModuleUsageByName.get(resolveOptions.name);
            const { bundle: publishedPackage, manifestSurface } = dependencies.versionManager.addVersionWithSurface({
                bundle: analyzedBundle,
                version: checkManifestVersion,
                mainPackageManifest: resolveOptions.mainPackageManifest,
                bundleDependencies: resolveOptions.bundleDependencies.map(function (bundleDependency) {
                    return { name: bundleDependency.name, version: checkManifestVersion };
                }),
                bundlePeerDependencies: resolveOptions.bundlePeerDependencies.map(function (bundleDependency) {
                    return { name: bundleDependency.name, version: checkManifestVersion };
                }),
                additionalPackageManifestAttributes: resolveOptions.additionalPackageManifestAttributes,
                allowMutableSpecifiers: resolveOptions.allowMutableSpecifiers,
                ...substitutionPublicModuleSourcePaths === undefined
                    ? {}
                    : { substitutionPublicModuleSourcePaths }
            });
            const entry = {
                bundle: analyzedBundle,
                manifestSurface,
                publishedPackage,
                sourceFolder: resolveOptions.sourcesFolder
            };
            return [ resolveOptions.name, entry ] as const;
        })
    );
}

function maybeBuildPublishedPackagesForChecks(
    dependencies: CheckEvaluationDependencies,
    configuration: PacktoryConfigurationWithoutRegistry,
    resolvedPackages: readonly ResolvedPackage[]
): PublishedPackagesForChecks | undefined {
    if (!checksRequirePublishedPackages(configuration.checks)) {
        return undefined;
    }

    return buildPublishedPackagesForChecks(
        dependencies,
        resolvedPackages,
        collectPublicModuleUsage(resolvedPackages.map(function (resolvedPackage) {
            return resolvedPackage.analyzedBundle;
        }))
    );
}

function tryBuildPublishedPackagesForChecks(
    dependencies: CheckEvaluationDependencies,
    configuration: PacktoryConfigurationWithoutRegistry,
    resolvedPackages: readonly ResolvedPackage[]
): Result<PublishedPackagesForChecks | undefined, CheckError> {
    try {
        return Result.ok(maybeBuildPublishedPackagesForChecks(dependencies, configuration, resolvedPackages));
    } catch (error) {
        return Result.err({ type: 'checks', issues: [ checkPackageIssue(error) ] });
    }
}

function createStaticCheckInputs(
    configuration: PacktoryConfigurationWithoutRegistry,
    resolvedPackages: readonly ResolvedPackage[]
): StaticCheckInputs {
    const perPackageSettings = new Map<string, (typeof configuration.packages)[number]['checks']>();
    const commonMainPackageManifest = configuration.commonPackageSettings?.mainPackageManifest;
    const packageConfigurations = Object.fromEntries(configuration.packages.map(function (packageConfiguration) {
        perPackageSettings.set(packageConfiguration.name, packageConfiguration.checks);

        return [
            packageConfiguration.name,
            {
                ...packageConfiguration,
                mainPackageManifest: packageConfiguration.mainPackageManifest ?? commonMainPackageManifest
            }
        ] as const;
    }));
    const bundles = resolvedPackages.map(function (resolvedPackage) {
        return resolvedPackage.analyzedBundle;
    });

    return { bundles, packageConfigurations, perPackageSettings };
}

export async function buildChecksResult<TResolved extends ResolvedPackage>(
    dependencies: CheckEvaluationDependencies,
    validated: ValidConfigurationWithoutRegistryResult,
    resolvedPackages: readonly TResolved[]
): Promise<Result<readonly TResolved[], CheckError>> {
    const { packtoryConfiguration: configuration } = validated;
    const checkInputs = createStaticCheckInputs(configuration, resolvedPackages);
    const publishedPackagesResult = tryBuildPublishedPackagesForChecks(dependencies, configuration, resolvedPackages);
    if (publishedPackagesResult.isErr) {
        return Result.err(publishedPackagesResult.error);
    }
    const checkIssues = await dependencies.runChecks({
        settings: configuration.checks ?? {},
        perPackageSettings: checkInputs.perPackageSettings,
        packageConfigurations: checkInputs.packageConfigurations,
        bundles: checkInputs.bundles,
        publishedPackages: publishedPackagesResult.value
    });

    if (hasAtLeast(checkIssues, 1)) {
        return Result.err({ type: 'checks', issues: checkIssues });
    }

    return Result.ok(resolvedPackages);
}
