import type { ResolutionKind } from '@arethetypeswrong/core';
import { z } from 'zod/mini';
import type { PublishedPackageWithManifest } from '../../published-package/published-package.ts';
import type { BoundExplicitSurface } from '../../package-surface/manifest-surface.ts';
import type { PublishedCheckPackage, PublishedCheckRuleDefinition, PublishedRuleRunInput } from '../rule.ts';
import type { DeclarationIntegritySummarizer, DeclarationMode } from './type-script-declaration-integrity.ts';
import type { PackageResolutionAnalyzer } from './type-script-package-resolution.ts';
import { summarizeResolutionReport } from './type-script-resolution-summary.ts';

type RuleName = 'typeScriptIntegrity';
const ruleName: RuleName = 'typeScriptIntegrity';
const checkedResolutionKinds: readonly [ResolutionKind, ...ResolutionKind[]] = [ 'node16-esm', 'bundler' ];
const declarationModeValues: readonly [DeclarationMode, ...DeclarationMode[]] = [ 'all', 'exports-graph' ];
const defaultDeclarationMode: DeclarationMode = 'all';

type GlobalShape = {
    readonly enabled: z.ZodMiniBoolean<boolean>;
    readonly checkJs: z.ZodMiniOptional<z.ZodMiniBoolean<boolean>>;
    readonly declarations: z.ZodMiniOptional<z.ZodMiniEnum<{ readonly [TMode in DeclarationMode]: TMode; }>>;
};

const globalSchema: z.ZodMiniObject<GlobalShape, z.core.$strict> = z.strictObject({
    enabled: z.boolean(),
    checkJs: z.optional(z.boolean()),
    declarations: z.optional(z.enum(declarationModeValues))
});

const perPackageSchema = z.strictObject({});

type GlobalConfiguration = Readonly<z.infer<typeof globalSchema>>;
type PerPackageConfiguration = Readonly<z.infer<typeof perPackageSchema>>;
type RunInput = PublishedRuleRunInput<typeof ruleName, GlobalConfiguration>;

export type TypeScriptIntegrityRule = PublishedCheckRuleDefinition<
    typeof ruleName,
    GlobalConfiguration,
    PerPackageConfiguration
>;

export const typeScriptIntegritySchemas: Pick<
    TypeScriptIntegrityRule,
    'globalSchema' | 'name' | 'perPackageSchema' | 'requiresPublishedPackages'
> = {
    name: ruleName,
    globalSchema,
    perPackageSchema,
    requiresPublishedPackages: true
};

export type TypeScriptIntegrityDependencies = {
    readonly analyzePackageResolution: PackageResolutionAnalyzer;
    readonly summarizeDeclarationIntegrity: (
        ...arguments_: Parameters<DeclarationIntegritySummarizer>
    ) => Promise<readonly string[]> | readonly string[];
};

function hasExecutableDeclarations(executables: NonNullable<BoundExplicitSurface['executables']>): boolean {
    return executables.some(function ({ root }) {
        return root.declarationFile !== undefined;
    });
}

export function createTypeScriptIntegrityRule(
    dependencies: TypeScriptIntegrityDependencies
): TypeScriptIntegrityRule {
    const { analyzePackageResolution, summarizeDeclarationIntegrity } = dependencies;

    async function summarizePackageResolution(
        packageName: string,
        publishedPackage: Readonly<PublishedPackageWithManifest>
    ): Promise<readonly string[]> {
        try {
            const report = await analyzePackageResolution(publishedPackage, checkedResolutionKinds);
            return summarizeResolutionReport(packageName, report, checkedResolutionKinds);
        } catch (error: unknown) {
            return [ `Package "${packageName}" failed TypeScript integrity: ${String(error)}` ];
        }
    }

    async function runForPackage(
        entry: PublishedCheckPackage,
        publishedPackages: ReadonlyMap<string, PublishedPackageWithManifest>,
        declarationMode: DeclarationMode
    ): Promise<readonly string[]> {
        const { bundle: { name, rootLayout }, publishedPackage } = entry;
        const { roots, manifestSurface } = rootLayout;
        if (
            Object.values(roots).every(function (root) {
                return root.javaScript === undefined;
            })
        ) {
            const hasDeclarations = Object.values(roots).some(function (root) {
                return root.declarationFile !== undefined;
            });
            if (hasDeclarations) {
                return summarizeDeclarationIntegrity(name, publishedPackage, declarationMode, publishedPackages);
            }
            return [];
        }
        if (manifestSurface.mode === 'explicit' && manifestSurface.modules === undefined) {
            return hasExecutableDeclarations(manifestSurface.executables)
                ? summarizeDeclarationIntegrity(name, publishedPackage, declarationMode, publishedPackages)
                : [];
        }

        return [
            ...await summarizePackageResolution(name, publishedPackage),
            ...await summarizeDeclarationIntegrity(name, publishedPackage, declarationMode, publishedPackages)
        ];
    }

    async function validatePackages(
        packages: RunInput['packages'],
        configuration: GlobalConfiguration
    ): Promise<readonly string[]> {
        const publishedPackages = new Map(Array.from(packages, function ([ name, { publishedPackage } ]) {
            return [ name, publishedPackage ] as const;
        }));
        const issues: string[] = [];
        for (const entry of packages.values()) {
            if (configuration.checkJs === true) {
                issues.push(
                    ...await summarizeDeclarationIntegrity(
                        entry.bundle.name,
                        entry.publishedPackage,
                        'javascript',
                        publishedPackages
                    )
                );
            }
            issues.push(
                ...await runForPackage(
                    entry,
                    publishedPackages,
                    configuration.declarations ?? defaultDeclarationMode
                )
            );
        }
        return issues;
    }

    async function run(input: RunInput): Promise<readonly string[]> {
        const configuration = input.settings?.typeScriptIntegrity;
        return configuration?.enabled === true ? validatePackages(input.packages, configuration) : [];
    }

    return {
        ...typeScriptIntegritySchemas,
        run
    };
}
