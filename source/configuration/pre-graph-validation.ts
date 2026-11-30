import { hasAtLeast, map, omit } from 'remeda';
import { Result } from 'true-myth';
import type { NonEmptyTuple } from 'type-fest';
import {
    packageListToRecord,
    type BuildSourceSettings,
    type PackageConfiguration,
    type PackageWithPublishSettings,
    type PackageBeforeScheduling,
    type PackageSourceConfiguration,
    type PacktoryConfigurationSettings,
    type ParsedPacktoryConfiguration
} from './configuration.ts';
import { validateChangelogSettings } from './changelog-settings.ts';
import { prependConfigurationIssues, type ConfigurationIssues } from './configuration-issues.ts';
import { validateDuplicatePackages } from './cross-package-validation.ts';
import {
    bindPackageDependencies,
    validateDependenciesExist,
    type PackageDependencyRoster
} from './dependency-existence-validation.ts';
import { resolvePackageRoots, type ResolvedPackageRoots } from './root-configuration-validation.ts';
import { resolvePackagePublishSettings, validateAllowScriptsConsistency } from './settings-validation.ts';

type UnboundPackages = {
    readonly configurations: readonly PackageConfiguration[];
    readonly packagesForScheduling: readonly PackageBeforeScheduling[];
};

export type PreparedPackages = {
    readonly configurations: readonly PackageConfiguration[];
    readonly packagesForScheduling: PackageDependencyRoster<PackageBeforeScheduling>;
};

type PackageRootValidation = {
    readonly name: string;
    readonly publishSettings: PackageConfiguration['publishSettings'];
    readonly sourceSettings: BuildSourceSettings;
    readonly roots: Result<ResolvedPackageRoots, ConfigurationIssues>;
};

function preparePackageRoots(
    packagesWithSources: NonEmptyTuple<PackageSourceConfiguration>
): NonEmptyTuple<PackageRootValidation> {
    return map(packagesWithSources, function ({ packageConfiguration, sourcesFolder, mainPackageManifest }) {
        return {
            name: packageConfiguration.name,
            publishSettings: packageConfiguration.publishSettings,
            sourceSettings: { sourcesFolder, mainPackageManifest },
            roots: resolvePackageRoots(packageConfiguration)
        };
    });
}

function packageReadyForScheduling(
    resolvedRoots: ResolvedPackageRoots,
    sourceSettings: BuildSourceSettings,
    publishSettings: PackageBeforeScheduling['publishSettings']
): PackageBeforeScheduling {
    const { packageConfiguration, ...layout } = resolvedRoots;
    return {
        ...omit(packageConfiguration, [ 'defaultModuleRoot', 'packageInterface', 'roots' ]),
        ...sourceSettings,
        ...layout,
        publishSettings
    };
}

function collectValidatedPackages(
    packages: readonly PackageWithPublishSettings<PackageRootValidation>[]
): UnboundPackages {
    const validated = packages.flatMap(function ({ roots, sourceSettings, publishSettings }) {
        if (roots.isErr) {
            return [];
        }
        return {
            packageConfiguration: roots.value.packageConfiguration,
            packageForScheduling: packageReadyForScheduling(roots.value, sourceSettings, publishSettings)
        };
    });
    return {
        configurations: validated.map(function (entry) {
            return entry.packageConfiguration;
        }),
        packagesForScheduling: validated.map(function (entry) {
            return entry.packageForScheduling;
        })
    };
}

function packageShapeIssues(
    changelogIssues: readonly string[],
    scriptIssues: readonly string[],
    rootIssues: readonly string[],
    dependencyIssues: () => readonly string[]
): ConfigurationIssues | undefined {
    const leadingIssues = [ ...changelogIssues, ...scriptIssues ];
    if (hasAtLeast(leadingIssues, 1)) {
        return [ ...leadingIssues, ...dependencyIssues(), ...rootIssues ];
    }
    return hasAtLeast(rootIssues, 1) ? prependConfigurationIssues(dependencyIssues(), rootIssues) : undefined;
}

type PreparedRootSettings = PackageWithPublishSettings<PackageRootValidation>;

function validatePackageSettings(
    packtoryConfiguration: ParsedPacktoryConfiguration,
    packages: NonEmptyTuple<PackageRootValidation>
): Result<NonEmptyTuple<PreparedRootSettings>, ConfigurationIssues> {
    const withPublishSettings = resolvePackagePublishSettings({
        commonPackageSettings: packtoryConfiguration.commonPackageSettings,
        packages
    });
    const rootIssues = Object.values(packageListToRecord(packages)).flatMap(function ({ roots }) {
        return roots.isErr ? roots.error : [];
    });
    const changelogIssues = validateChangelogSettings(packtoryConfiguration);
    const scriptIssues = validateAllowScriptsConsistency(packtoryConfiguration);
    function dependencyIssues(): readonly string[] {
        return validateDependenciesExist(packtoryConfiguration.packages);
    }

    if (withPublishSettings.isErr) {
        return Result.err(prependConfigurationIssues(changelogIssues, [
            withPublishSettings.error,
            ...scriptIssues,
            ...dependencyIssues(),
            ...rootIssues
        ]));
    }

    const issues = packageShapeIssues(changelogIssues, scriptIssues, rootIssues, dependencyIssues);
    return issues === undefined ? Result.ok(withPublishSettings.value) : Result.err(issues);
}

function resolveConfigurationPackages(
    packtoryConfiguration: ParsedPacktoryConfiguration,
    packagesWithSources: NonEmptyTuple<PackageSourceConfiguration>
): Result<PreparedPackages, ConfigurationIssues> {
    const packages = preparePackageRoots(packagesWithSources);
    return validatePackageSettings(packtoryConfiguration, packages).andThen(function (entries) {
        const { configurations, packagesForScheduling } = collectValidatedPackages(entries);
        return bindPackageDependencies(packagesForScheduling).map(function (roster) {
            return { configurations, packagesForScheduling: roster };
        });
    });
}

function configurationWithPackages(
    settings: PacktoryConfigurationSettings,
    packagesWithSources: NonEmptyTuple<PackageSourceConfiguration>
): ParsedPacktoryConfiguration {
    return {
        ...settings,
        packages: map(packagesWithSources, function ({ packageConfiguration }) {
            return packageConfiguration;
        })
    };
}

type PackagePreparation = {
    readonly duplicateIssues: readonly string[];
    readonly prepared: Result<PreparedPackages, ConfigurationIssues>;
};

export function preparePackagesForGraph(
    settings: PacktoryConfigurationSettings,
    packagesWithSources: NonEmptyTuple<PackageSourceConfiguration>
): PackagePreparation {
    const configuration = configurationWithPackages(settings, packagesWithSources);
    return {
        duplicateIssues: validateDuplicatePackages(configuration.packages),
        prepared: resolveConfigurationPackages(configuration, packagesWithSources)
    };
}
