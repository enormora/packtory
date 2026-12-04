import { z } from 'zod/mini';
import { emptyPerPackageSchema, enabledOnlyGlobalSchema, type PublishedCheckRuleDefinition } from '../rule.ts';
import { maximumBundleSizeRule } from './maximum-bundle-size.ts';
import { noDevelopmentDependencyImportsRule } from './no-development-dependency-imports.ts';
import { noDuplicatedFilesRule } from './no-duplicated-files.ts';
import { noSideEffectsRule } from './no-side-effects.ts';
import { noUnexposedExecutablesRule } from './no-unexposed-executables.ts';
import { noUnusedBundleDependenciesRule } from './no-unused-bundle-dependencies.ts';
import { requiredFilesRule } from './required-files.ts';
import { uniqueTargetPathsRule } from './unique-target-paths.ts';

const declarationModeValues = [ 'all', 'exports-graph' ] as const;
export type DeclarationMode = typeof declarationModeValues[number];

type PublishedRuleSchemas<Name extends string, Settings extends { readonly enabled: boolean; }> = Pick<
    PublishedCheckRuleDefinition<Name, Settings, Readonly<z.infer<typeof emptyPerPackageSchema>>>,
    'globalSchema' | 'name' | 'perPackageSchema' | 'requiresPublishedPackages'
>;

const typeScriptIntegrityGlobalSchema = z.strictObject({
    enabled: z.boolean(),
    declarations: z.optional(z.enum(declarationModeValues))
});

export const typeScriptIntegritySchemas: PublishedRuleSchemas<
    'typeScriptIntegrity',
    Readonly<z.infer<typeof typeScriptIntegrityGlobalSchema>>
> = {
    name: 'typeScriptIntegrity',
    globalSchema: typeScriptIntegrityGlobalSchema,
    perPackageSchema: emptyPerPackageSchema,
    requiresPublishedPackages: true
};

export const nodeEngineCompatibilitySchemas: PublishedRuleSchemas<
    'nodeEngineCompatibility',
    Readonly<z.infer<typeof enabledOnlyGlobalSchema>>
> = {
    name: 'nodeEngineCompatibility',
    globalSchema: enabledOnlyGlobalSchema,
    perPackageSchema: emptyPerPackageSchema,
    requiresPublishedPackages: true
};

export const checkRuleSchemas = {
    typeScriptIntegrity: typeScriptIntegritySchemas,
    noDuplicatedFiles: noDuplicatedFilesRule,
    requiredFiles: requiredFilesRule,
    maximumBundleSize: maximumBundleSizeRule,
    noUnusedBundleDependencies: noUnusedBundleDependenciesRule,
    noDevelopmentDependencyImports: noDevelopmentDependencyImportsRule,
    uniqueTargetPaths: uniqueTargetPathsRule,
    noSideEffects: noSideEffectsRule,
    noUnexposedExecutables: noUnexposedExecutablesRule,
    nodeEngineCompatibility: nodeEngineCompatibilitySchemas
};
