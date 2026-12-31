import { map, uniqueBy } from 'remeda';
import { all, Result } from 'true-myth/result';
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
import { validateChangelogSettings } from './changelog-settings-validation.ts';
import {
    hasConfigurationIssues,
    prependConfigurationIssues,
    type ConfigurationIssues
} from './configuration-issues.ts';
import { validateDuplicatePackages } from './cross-package-validation.ts';
import {
    bindPackageDependencies,
    validateDependenciesExist,
    type PackageDependencyRoster
} from './dependency-existence-validation.ts';
import { resolvePackageRoots, type ResolvedPackageRoots } from './root-configuration-validation.ts';
import { resolvePackagePublishSettings, validateAllowScriptsConsistency } from './settings-validation.ts';

export type PreparedPackages = {
    readonly configurations: NonEmptyTuple<PackageConfiguration>;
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
    const { defaultModuleRoot, packageInterface, roots, ...settings } = packageConfiguration;
    return {
        ...settings,
        ...sourceSettings,
        ...layout,
        publishSettings
    };
}

function collectValidatedPackages(
    packages: NonEmptyTuple<PreparedRootSettings>
): Result<PreparedPackages, ConfigurationIssues> {
    const packagesByName = new Map<string, [PreparedRootSettings]>();
    const registrations = map(packages, function (entry) {
        const registration: [PreparedRootSettings] = packagesByName.get(entry.name) ?? [ entry ];
        registration[0] = entry;
        packagesByName.set(entry.name, registration);
        return registration;
    });
    const effectivePackages = uniqueBy(registrations, function ([ effective ]) {
        return effective.name;
    });
    const validated = all(map(effectivePackages, function ([ effective ]) {
        return effective.roots.map(function (roots) {
            return {
                configuration: roots.packageConfiguration,
                packageForScheduling: packageReadyForScheduling(
                    roots,
                    effective.sourceSettings,
                    effective.publishSettings
                )
            };
        });
    }));
    return validated.andThen(function (entries) {
        const bound = bindPackageDependencies(map(entries, function ({ packageForScheduling }) {
            return packageForScheduling;
        }));
        return bound.map(function (packagesForScheduling) {
            return {
                configurations: map(entries, function ({ configuration }) {
                    return configuration;
                }),
                packagesForScheduling
            };
        });
    });
}

function packageShapeIssues(
    changelogIssues: readonly string[],
    scriptIssues: readonly string[],
    rootIssues: readonly string[],
    dependencyIssues: () => readonly string[]
): ConfigurationIssues | undefined {
    const leadingIssues: readonly string[] = [ ...changelogIssues, ...scriptIssues ];
    if (hasConfigurationIssues(leadingIssues)) {
        return [ ...leadingIssues, ...dependencyIssues(), ...rootIssues ];
    }
    return hasConfigurationIssues(rootIssues) ? prependConfigurationIssues(dependencyIssues(), rootIssues) : undefined;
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
    return validatePackageSettings(packtoryConfiguration, packages).andThen(collectValidatedPackages);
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
