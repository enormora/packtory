import type {
    PackageForBuild,
    PackageRootLayout,
    PacktoryConfiguration,
    PacktoryConfigurationWithoutRegistry
} from '../configuration/configuration.ts';
import type { ValidConfigurationResult } from '../configuration/validation.ts';
import type { SourceManualVersioningSettings, VersionProvider } from '../configuration/manual-versioning-settings.ts';
import type { PublishVersioningSettings } from '../configuration/versioning-settings.ts';
import type { BundleSubstitutionSource } from '../linker/linked-bundle.ts';
import type { PublishedPackageWithManifest } from '../published-package/published-package.ts';
import { collectGeneratedAttributionPaths } from './generated-attribution-paths.ts';
import {
    preparePackageOptions,
    type SharedPackageOptions,
    type VersioningSettings
} from './options/prepare-package-options.ts';
import type {
    CompletedBundleDependencies,
    ResolvedBundleDependencies
} from './options/bundle-dependency-resolution.ts';
import type {
    AdditionalChangelogSourceFiles,
    PublishSettings
} from './options/setting-resolvers.ts';

export type BuildOptions = SharedPackageOptions<PublishedPackageWithManifest> & {
    readonly version: string;
};

type PackageAttributionOptions = {
    readonly additionalChangelogSourceFiles: AdditionalChangelogSourceFiles;
};

type BuildAndPublishSharedOptions = PackageAttributionOptions & SharedPackageOptions<PublishedPackageWithManifest>;

export type BuildAndPublishOptions = BuildAndPublishSharedOptions & {
    readonly bundleDependencyClosure: readonly PublishedPackageWithManifest[];
    readonly registrySettings: NonNullable<PacktoryConfiguration['registrySettings']>;
    readonly publishSettings: PublishSettings;
    readonly versioning: PublishVersioningSettings;
    readonly ignoredAttributionPaths: readonly string[];
};

export type ResolveAndLinkOptions = PackageAttributionOptions & SharedPackageOptions<BundleSubstitutionSource>;

type BuildAndPublishMappingContext = {
    readonly completedDependencies: CompletedBundleDependencies<PublishedPackageWithManifest>;
    readonly ignoredAttributionPaths: readonly string[];
    readonly resolveVersionSource?: VersionSourceResolver | undefined;
};

type VersionSourceResolverInput = {
    readonly packageName: string;
    readonly source: SourceManualVersioningSettings;
    readonly packtoryConfiguration: PacktoryConfiguration;
};

export type VersionSourceResolver = (input: VersionSourceResolverInput) => VersionProvider;

function resolveVersioning(
    packageName: string,
    versioning: VersioningSettings,
    packtoryConfiguration: PacktoryConfiguration,
    resolveVersionSource: VersionSourceResolver | undefined
): PublishVersioningSettings {
    if (versioning.source === undefined) {
        return versioning;
    }
    if (resolveVersionSource === undefined) {
        throw new Error(`Manual version source "${versioning.source}" is not available`);
    }
    return {
        automatic: false,
        provideVersion: resolveVersionSource({ packageName, source: versioning, packtoryConfiguration })
    };
}

function configurationToBuildAndPublishOptions(
    packageConfiguration: PackageForBuild,
    packtoryConfiguration: PacktoryConfiguration,
    context: BuildAndPublishMappingContext
): BuildAndPublishOptions & PackageRootLayout {
    const { additionalChangelogSourceFiles, sharedOptions, versioning } = preparePackageOptions(
        packageConfiguration,
        packtoryConfiguration,
        context.completedDependencies
    );
    return {
        ...sharedOptions,
        additionalChangelogSourceFiles,
        bundleDependencyClosure: context.completedDependencies.bundleDependencyClosure,
        versioning: resolveVersioning(
            packageConfiguration.name,
            versioning,
            packtoryConfiguration,
            context.resolveVersionSource
        ),
        registrySettings: packtoryConfiguration.registrySettings ?? {},
        publishSettings: packageConfiguration.publishSettings,
        ignoredAttributionPaths: context.ignoredAttributionPaths
    };
}

export type BuildOptionsForPackage = (
    packageConfiguration: PackageForBuild,
    completedDependencies: CompletedBundleDependencies<PublishedPackageWithManifest>
) => BuildAndPublishOptions & PackageRootLayout;

export function createBuildOptionsForPackage(
    configuration: ValidConfigurationResult,
    repositoryFolder: string,
    resolveVersionSource: VersionSourceResolver | undefined
): BuildOptionsForPackage {
    const { packtoryConfiguration, packageSourceFolders } = configuration;
    const ignoredAttributionPaths = collectGeneratedAttributionPaths(
        repositoryFolder,
        packtoryConfiguration.changelog?.outputs ?? [],
        packageSourceFolders
    );
    return function (packageConfiguration, completedDependencies) {
        return configurationToBuildAndPublishOptions(
            packageConfiguration,
            packtoryConfiguration,
            {
                completedDependencies,
                ignoredAttributionPaths,
                resolveVersionSource
            }
        );
    };
}

export function configurationToResolveAndLinkOptions(
    packageConfiguration: PackageForBuild,
    packtoryConfiguration: PacktoryConfigurationWithoutRegistry,
    dependencies: ResolvedBundleDependencies<BundleSubstitutionSource>
): PackageRootLayout & ResolveAndLinkOptions {
    const { additionalChangelogSourceFiles, sharedOptions } = preparePackageOptions(
        packageConfiguration,
        packtoryConfiguration,
        dependencies
    );

    return {
        ...sharedOptions,
        additionalChangelogSourceFiles
    };
}
