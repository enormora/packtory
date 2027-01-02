import { hasAtLeast, mapValues } from 'remeda';
import { Result } from 'true-myth';
import type { Except } from 'type-fest';
import type { ConfigurationIssues } from './configuration-issues.ts';
import type { ParsedLegacyPackageConfiguration, ParsedPackageConfiguration } from './configuration.ts';
import type { PackageInterface } from './package-interface.ts';

type PublicEntries = NonNullable<ParsedPackageConfiguration['publicEntries']>;
type Roots = ParsedLegacyPackageConfiguration['roots'];
type PackageSettings = Except<ParsedLegacyPackageConfiguration, 'defaultModuleRoot' | 'packageInterface' | 'roots'>;

function exposePublicEntries(
    publicEntries: PublicEntries,
    privateRoots: readonly string[]
): PackageInterface | undefined {
    const entries = Object.entries(publicEntries);
    const modules = entries.flatMap(function ([ root, { specifiers } ]) {
        return specifiers?.map(function (specifier) {
            return { root, export: specifier };
        }) ?? [];
    });
    const executables = entries.flatMap(function ([ root, { binNames } ]) {
        return binNames?.map(function (name) {
            return { root, name };
        }) ?? [];
    });
    const privateEntries = hasAtLeast(privateRoots, 1) ? { privateRoots } : {};
    const hasExecutables = hasAtLeast(executables, 1);
    if (hasAtLeast(modules, 1)) {
        return { modules, ...hasExecutables ? { executables } : {}, ...privateEntries };
    }
    return hasExecutables ? { executables, ...privateEntries } : undefined;
}

function assembleEntryLayout(
    settings: PackageSettings,
    publicEntries: PublicEntries,
    privateEntries: Roots
): Result<ParsedLegacyPackageConfiguration, ConfigurationIssues> {
    const privateNames = Object.keys(privateEntries);
    const surface = exposePublicEntries(publicEntries, privateNames);
    if (surface === undefined && privateNames.length > 0) {
        return Result.err([
            `Package "${settings.name}" must declare a public entry when private entries are present`
        ]);
    }

    const publicSources = mapValues(publicEntries, function ({ source }) {
        return source;
    });
    const roots = { ...publicSources, ...privateEntries };
    return Result.ok({ ...settings, roots, ...surface === undefined ? {} : { packageInterface: surface } });
}

function requireNamedEntries(
    configuration: ParsedPackageConfiguration
): Result<ParsedLegacyPackageConfiguration, ConfigurationIssues> {
    const { name, publicEntries, privateEntries, roots, defaultModuleRoot, packageInterface, ...settings } =
        configuration;
    if (roots !== undefined || defaultModuleRoot !== undefined || packageInterface !== undefined) {
        return Result.err([
            `Package "${name}" cannot combine package entries with roots, defaultModuleRoot or packageInterface`
        ]);
    }
    if (publicEntries === undefined) {
        return Result.err([ `Package "${name}" must declare publicEntries when privateEntries is configured` ]);
    }
    return assembleEntryLayout({ name, ...settings }, publicEntries, privateEntries ?? {});
}

function hasLegacyRoots(
    configuration: ParsedPackageConfiguration
): configuration is ParsedLegacyPackageConfiguration {
    return configuration.roots !== undefined;
}

export function resolveEntryLayout(
    configuration: ParsedPackageConfiguration
): Result<ParsedLegacyPackageConfiguration, ConfigurationIssues> {
    const { name, publicEntries, privateEntries } = configuration;
    if (publicEntries !== undefined || privateEntries !== undefined) {
        return requireNamedEntries(configuration);
    }
    return hasLegacyRoots(configuration)
        ? Result.ok(configuration)
        : Result.err([ `Package "${name}" must declare roots or publicEntries` ]);
}
