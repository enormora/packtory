import type {
    PackageConfiguration,
    PackageForBuild,
    PackageRootLayout,
    PacktoryConfigurationWithoutRegistry
} from '../../configuration/configuration.ts';
import type { AdditionalPackageManifestAttributes, MainPackageManifest } from '../../configuration/package-manifest.ts';
import type { DeadCodeEliminationSettings } from '../../configuration/dead-code-elimination-settings.ts';
import type { ResourceResolveOptions } from '../../resource-resolver/resource-resolve-options.ts';
import { normalizeRoot } from '../normalize-paths.ts';
import type { ResolvedBundleDependencies } from './bundle-dependency-resolution.ts';
import {
    buildAdditionalPackageManifestAttributes,
    resolveAdditionalFiles,
    resolveAdditionalChangelogSourceFiles,
    resolveAllowMutableSpecifiers,
    resolveDeadCodeElimination,
    resolveIncludeSourceMapFiles,
    type AdditionalChangelogSourceFiles
} from './setting-resolvers.ts';

export type VersioningSettings = NonNullable<PackageConfiguration['versioning']>;

type PackageBuildInputs<TBundle extends { readonly name: string; }> = {
    readonly additionalPackageManifestAttributes: AdditionalPackageManifestAttributes;
    readonly allowMutableSpecifiers: readonly string[];
    readonly mainPackageManifest: MainPackageManifest;
    readonly sourcesFolder: ResourceResolveOptions['sourcesFolder'];
    readonly name: ResourceResolveOptions['name'];
    readonly exportPackageManifest?: ResourceResolveOptions['exportPackageManifest'];
    readonly includeSourceMapFiles: ResourceResolveOptions['includeSourceMapFiles'];
    readonly additionalFiles: ResourceResolveOptions['additionalFiles'];
    readonly bundleDependencies: readonly TBundle[];
    readonly bundlePeerDependencies: readonly TBundle[];
    readonly deadCodeElimination?: DeadCodeEliminationSettings | undefined;
};

type PackageSurfaceInputs = Pick<ResourceResolveOptions, 'roots' | 'surface'>;
type NamedBundle = { readonly name: string; };
export type SharedPackageOptions<TBundle extends NamedBundle> = PackageBuildInputs<TBundle> & PackageSurfaceInputs;
type ScheduledSharedPackageOptions<TBundle extends NamedBundle> = PackageBuildInputs<TBundle> & PackageRootLayout;

export type PreparedPackageOptions<TBundle extends { readonly name: string; }> = {
    readonly additionalChangelogSourceFiles: AdditionalChangelogSourceFiles;
    readonly sharedOptions: ScheduledSharedPackageOptions<TBundle>;
    readonly versioning: VersioningSettings;
};

function normalizeRootLayout(layout: PackageRootLayout, sourcesFolder: string): PackageRootLayout {
    const { surface } = layout;
    if (surface.mode === 'files') {
        return { roots: {}, surface };
    }

    const roots = Object.fromEntries(
        Object.entries(layout.roots).map(function ([ identifier, root ]) {
            return [ identifier, normalizeRoot(root, sourcesFolder) ] as const;
        })
    );
    return { roots, surface };
}

function buildSharedOptions<TBundle extends { readonly name: string; }>(
    packageConfiguration: PackageForBuild,
    packtoryConfiguration: PacktoryConfigurationWithoutRegistry,
    dependencies: ResolvedBundleDependencies<TBundle>
): ScheduledSharedPackageOptions<TBundle> {
    const { sourcesFolder, mainPackageManifest } = packageConfiguration;
    return {
        ...normalizeRootLayout(packageConfiguration, sourcesFolder),
        name: packageConfiguration.name,
        exportPackageManifest: packageConfiguration.exportPackageManifest,
        sourcesFolder,
        includeSourceMapFiles: resolveIncludeSourceMapFiles(packageConfiguration, packtoryConfiguration),
        additionalFiles: resolveAdditionalFiles(packageConfiguration, sourcesFolder, packtoryConfiguration),
        mainPackageManifest,
        additionalPackageManifestAttributes: buildAdditionalPackageManifestAttributes(
            packageConfiguration,
            packtoryConfiguration
        ),
        allowMutableSpecifiers: resolveAllowMutableSpecifiers(packageConfiguration, packtoryConfiguration),
        deadCodeElimination: resolveDeadCodeElimination(packageConfiguration, packtoryConfiguration),
        bundleDependencies: dependencies.bundleDependencies,
        bundlePeerDependencies: dependencies.bundlePeerDependencies
    };
}

export function preparePackageOptions<TBundle extends { readonly name: string; }>(
    packageConfiguration: PackageForBuild,
    packtoryConfiguration: PacktoryConfigurationWithoutRegistry,
    dependencies: ResolvedBundleDependencies<TBundle>
): PreparedPackageOptions<TBundle> {
    const sharedOptions = buildSharedOptions(packageConfiguration, packtoryConfiguration, dependencies);
    const additionalChangelogSourceFiles = resolveAdditionalChangelogSourceFiles(
        packageConfiguration,
        packtoryConfiguration
    );
    const versioning = packageConfiguration.versioning ?? { automatic: true };

    return { additionalChangelogSourceFiles, sharedOptions, versioning };
}
