import { hasAtLeast } from 'remeda';
import { Result } from 'true-myth';
import { explicitPackageSurface, implicitPackageSurface } from '../package-surface/surface.ts';
import type {
    PackageConfiguration,
    PackageRootLayout,
    ParsedLegacyPackageConfiguration,
    ParsedPackageConfiguration
} from './configuration.ts';
import { prependConfigurationIssues, type ConfigurationIssues } from './configuration-issues.ts';
import { resolveEntryLayout } from './package-entry-layout.ts';

type PackageRoots = Pick<ParsedLegacyPackageConfiguration, 'name' | 'roots'>;
type ExplicitPackageRoots = PackageRoots & {
    readonly packageInterface: NonNullable<ParsedLegacyPackageConfiguration['packageInterface']>;
};
export type ResolvedPackageRoots = PackageRootLayout & {
    readonly packageConfiguration: PackageConfiguration;
};

type ExplicitRootEntryResult = {
    readonly issues: readonly string[];
    readonly rootIdentifiers: ReadonlySet<string>;
};

type ExplicitRootEntryValidation<TEntry extends { readonly root: string; }> = {
    readonly duplicateLabel: string;
    readonly entries: readonly TEntry[];
    readonly entryNameFor: (entry: TEntry) => string;
    readonly referenceLabel: string;
};

function unknownRootIssue(
    packageConfiguration: PackageRoots,
    referenceName: string,
    rootIdentifier: string
): string | undefined {
    if (!Object.hasOwn(packageConfiguration.roots, rootIdentifier)) {
        return `Package "${packageConfiguration.name}" ${referenceName} references unknown root "${rootIdentifier}"`;
    }
    return undefined;
}

function duplicateEntryIssue(
    packageConfiguration: ExplicitPackageRoots,
    seenValues: ReadonlySet<string>,
    value: string,
    label: string
): string | undefined {
    if (seenValues.has(value)) {
        return `Package "${packageConfiguration.name}" declares duplicate ${label} "${value}"`;
    }
    return undefined;
}

function definedIssues(...issues: readonly (string | undefined)[]): readonly string[] {
    return issues.filter(function (issue) {
        return issue !== undefined;
    });
}

function validateExplicitRootEntries<TEntry extends { readonly root: string; }>(
    packageConfiguration: ExplicitPackageRoots,
    validation: ExplicitRootEntryValidation<TEntry>
): ExplicitRootEntryResult {
    const issues: string[] = [];
    const seenValues = new Set<string>();
    const rootIdentifiers = new Set<string>();

    for (const entry of validation.entries) {
        const entryName = validation.entryNameFor(entry);
        issues.push(
            ...definedIssues(
                unknownRootIssue(packageConfiguration, `${validation.referenceLabel} "${entryName}"`, entry.root),
                duplicateEntryIssue(packageConfiguration, seenValues, entryName, validation.duplicateLabel)
            )
        );
        seenValues.add(entryName);
        rootIdentifiers.add(entry.root);
    }

    return { issues, rootIdentifiers };
}

function validateExplicitPublicEntries(packageConfiguration: ExplicitPackageRoots): ExplicitRootEntryResult {
    const modules = validateExplicitRootEntries(packageConfiguration, {
        duplicateLabel: 'export key',
        entries: packageConfiguration.packageInterface.modules ?? [],
        entryNameFor(entry) {
            return entry.export;
        },
        referenceLabel: 'module export'
    });
    const executables = validateExplicitRootEntries(packageConfiguration, {
        duplicateLabel: 'bin name',
        entries: packageConfiguration.packageInterface.executables ?? [],
        entryNameFor(entry) {
            return entry.name;
        },
        referenceLabel: 'bin'
    });
    return {
        issues: [ ...modules.issues, ...executables.issues ],
        rootIdentifiers: new Set([ ...modules.rootIdentifiers, ...executables.rootIdentifiers ])
    };
}

function validateExplicitPrivateRoots(
    packageConfiguration: ExplicitPackageRoots,
    publicRootIdentifiers: ReadonlySet<string>
): ExplicitRootEntryResult {
    const packageName = packageConfiguration.name;
    const issues: string[] = [];
    const seenRootIdentifiers = new Set<string>();
    const rootIdentifiers = new Set<string>();
    const privateRoots = packageConfiguration.packageInterface.privateRoots ?? [];

    for (const rootIdentifier of privateRoots) {
        issues.push(
            ...definedIssues(
                unknownRootIssue(packageConfiguration, `private root "${rootIdentifier}"`, rootIdentifier),
                duplicateEntryIssue(packageConfiguration, seenRootIdentifiers, rootIdentifier, 'private root'),
                publicRootIdentifiers.has(rootIdentifier)
                    ? `Package "${packageName}" root "${rootIdentifier}" cannot be both public and private`
                    : undefined
            )
        );
        seenRootIdentifiers.add(rootIdentifier);
        rootIdentifiers.add(rootIdentifier);
    }

    return { issues, rootIdentifiers };
}

function collectExplicitUnusedRootIssues(
    packageConfiguration: ExplicitPackageRoots,
    usedRootIdentifiers: ReadonlySet<string>
): readonly string[] {
    const issues: string[] = [];

    for (const rootIdentifier of Object.keys(packageConfiguration.roots)) {
        if (!usedRootIdentifiers.has(rootIdentifier)) {
            issues.push(
                `Package "${packageConfiguration.name}" defines unused root "${rootIdentifier}" in explicit mode`
            );
        }
    }

    return issues;
}

function validateExplicitRootConfiguration(packageConfiguration: ExplicitPackageRoots): readonly string[] {
    const publicEntries = validateExplicitPublicEntries(packageConfiguration);
    const privateRoots = validateExplicitPrivateRoots(packageConfiguration, publicEntries.rootIdentifiers);
    const usedRootIdentifiers = new Set([ ...publicEntries.rootIdentifiers, ...privateRoots.rootIdentifiers ]);
    return [
        ...publicEntries.issues,
        ...privateRoots.issues,
        ...collectExplicitUnusedRootIssues(packageConfiguration, usedRootIdentifiers)
    ];
}

function validateDuplicateRootJavaScriptTargets(packageConfiguration: PackageRoots): readonly string[] {
    const packageName = packageConfiguration.name;
    const issues: string[] = [];
    const javaScriptPaths = new Map<string, string>();

    const javaScriptRoots = Object.entries(packageConfiguration.roots).flatMap(function ([ identifier, root ]) {
        return root.javaScript === undefined ? [] : [ [ identifier, root.javaScript ] as const ];
    });
    for (const [ rootIdentifier, javaScript ] of javaScriptRoots) {
        const previous = javaScriptPaths.get(javaScript);
        if (previous === undefined) {
            javaScriptPaths.set(javaScript, rootIdentifier);
        } else {
            issues.push(
                `Package "${packageName}" maps both root "${previous}" and "${rootIdentifier}" to "${javaScript}"`
            );
        }
    }

    return issues;
}

function resolveImplicitSurface(
    packageConfiguration: ParsedLegacyPackageConfiguration
): Result<PackageRootLayout, ConfigurationIssues> {
    const { defaultModuleRoot, name, roots } = packageConfiguration;
    if (defaultModuleRoot !== undefined && !Object.hasOwn(roots, defaultModuleRoot)) {
        return Result.err([ `Package "${name}" references unknown defaultModuleRoot "${defaultModuleRoot}"` ]);
    }

    const [ first, second ] = Object.keys(roots);
    if (second === undefined) {
        return Result.ok(
            first === undefined
                ? { roots: {}, surface: { mode: 'files' } }
                : { roots, surface: implicitPackageSurface(first) }
        );
    }
    return defaultModuleRoot === undefined
        ? Result.err([ `Package "${name}" must define defaultModuleRoot when multiple roots exist` ])
        : Result.ok({ roots, surface: implicitPackageSurface(defaultModuleRoot) });
}

function resolveExplicitSurface(
    packageConfiguration: ExplicitPackageRoots
): Result<PackageRootLayout, ConfigurationIssues> {
    const issues = validateExplicitRootConfiguration(packageConfiguration);
    return hasAtLeast(issues, 1)
        ? Result.err(issues)
        : Result.ok({
            roots: packageConfiguration.roots,
            surface: explicitPackageSurface(packageConfiguration.packageInterface)
        });
}

function hasConsistentRootMode(
    packageConfiguration: ParsedLegacyPackageConfiguration
): packageConfiguration is PackageConfiguration {
    return packageConfiguration.packageInterface === undefined || packageConfiguration.defaultModuleRoot === undefined;
}

function resolveDeclaredRoots(
    packageConfiguration: ParsedLegacyPackageConfiguration
): Result<ResolvedPackageRoots, ConfigurationIssues> {
    const duplicateRootIssues = validateDuplicateRootJavaScriptTargets(packageConfiguration);
    const { name, roots, packageInterface } = packageConfiguration;
    const layout = packageInterface === undefined
        ? resolveImplicitSurface(packageConfiguration)
        : resolveExplicitSurface({ name, roots, packageInterface });
    if (!hasConsistentRootMode(packageConfiguration)) {
        return Result.err(prependConfigurationIssues(duplicateRootIssues, [
            `Package "${name}" cannot combine defaultModuleRoot with packageInterface; ` +
            'remove defaultModuleRoot in explicit mode',
            ...layout.isErr ? layout.error : []
        ]));
    }
    if (layout.isErr) {
        return Result.err(prependConfigurationIssues(duplicateRootIssues, layout.error));
    }
    return hasAtLeast(duplicateRootIssues, 1)
        ? Result.err(duplicateRootIssues)
        : Result.ok({ packageConfiguration, ...layout.value });
}

export function resolvePackageRoots(
    packageConfiguration: ParsedPackageConfiguration
): Result<ResolvedPackageRoots, ConfigurationIssues> {
    return resolveEntryLayout(packageConfiguration).andThen(resolveDeclaredRoots);
}
