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

type RootReference = readonly [name: string, root: string];

type RootReferences = {
    readonly label: string;
    readonly duplicateLabel: string;
    readonly entries: readonly RootReference[];
};

function collectModuleReferences(packageInterface: ExplicitPackageRoots['packageInterface']): RootReferences {
    return {
        label: 'module export',
        duplicateLabel: 'export key',
        entries: packageInterface.modules?.map(function (entry) {
            return [ entry.export, entry.root ];
        }) ?? []
    };
}

function collectExecutableReferences(packageInterface: ExplicitPackageRoots['packageInterface']): RootReferences {
    return {
        label: 'bin',
        duplicateLabel: 'bin name',
        entries: packageInterface.executables?.map(function (entry) {
            return [ entry.name, entry.root ];
        }) ?? []
    };
}

function collectPrivateReferences(packageInterface: ExplicitPackageRoots['packageInterface']): RootReferences {
    return {
        label: 'private root',
        duplicateLabel: 'private root',
        entries: packageInterface.privateRoots?.map(function (root) {
            return [ root, root ];
        }) ?? []
    };
}

function collectReferenceIssues(
    configuration: ExplicitPackageRoots,
    references: RootReferences,
    publicRoots: ReadonlySet<string>
): readonly string[] {
    const seen = new Set<string>();
    const label = `Package "${configuration.name}"`;
    return references.entries.flatMap(function ([ name, root ]) {
        const exists = Object.hasOwn(configuration.roots, root);
        const duplicate = seen.has(name);
        seen.add(name);
        return [
            exists ? undefined : `${label} ${references.label} "${name}" references unknown root "${root}"`,
            duplicate ? `${label} declares duplicate ${references.duplicateLabel} "${name}"` : undefined,
            publicRoots.has(root) ? `${label} root "${root}" cannot be both public and private` : undefined
        ]
            .filter(function (issue) {
                return issue !== undefined;
            });
    });
}

function collectRootNames(references: readonly RootReference[]): ReadonlySet<string> {
    return new Set(references.map(function ([ , root ]) {
        return root;
    }));
}

function collectUnusedRootIssues(
    configuration: ExplicitPackageRoots,
    referencedRoots: ReadonlySet<string>
): readonly string[] {
    return Object.keys(configuration.roots).flatMap(function (root) {
        return referencedRoots.has(root)
            ? []
            : `Package "${configuration.name}" defines unused root "${root}" in explicit mode`;
    });
}

function validateExplicitRootConfiguration(configuration: ExplicitPackageRoots): readonly string[] {
    const { packageInterface } = configuration;
    const modules = collectModuleReferences(packageInterface);
    const executables = collectExecutableReferences(packageInterface);
    const privateRoots = collectPrivateReferences(packageInterface);
    const publicEntries = [ ...modules.entries, ...executables.entries ];
    const publicRootNames = collectRootNames(publicEntries);
    const referencedRootNames = collectRootNames([ ...publicEntries, ...privateRoots.entries ]);
    const noConflictingRoots: ReadonlySet<string> = new Set();
    return [
        ...collectReferenceIssues(configuration, modules, noConflictingRoots),
        ...collectReferenceIssues(configuration, executables, noConflictingRoots),
        ...collectReferenceIssues(configuration, privateRoots, publicRootNames),
        ...collectUnusedRootIssues(configuration, referencedRootNames)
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
