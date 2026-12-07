import { z } from 'zod/mini';
import { nonEmptyStringSchema } from '../../configuration/base-validations.ts';

type EnabledSettings = { readonly enabled: boolean; };
type PathAllowListSettings = { readonly allowList?: readonly string[] | undefined; };
type RequiredFilesSettings = { readonly files?: readonly string[] | undefined; };
type SizeLimitSettings = { readonly bytes?: number | undefined; };

const enabledOnlyGlobalSchema: z.ZodMiniType<EnabledSettings> = z.strictObject({ enabled: z.boolean() });
const emptyPerPackageSchema: z.ZodMiniType<Readonly<Record<string, never>>> = z.strictObject({});

const pathAllowListShape = {
    allowList: z.optional(z.readonly(z.array(nonEmptyStringSchema)))
};
const pathAllowListGlobalSchema: z.ZodMiniType<EnabledSettings & PathAllowListSettings> = z.strictObject({
    enabled: z.boolean(),
    ...pathAllowListShape
});
const pathAllowListPerPackageSchema: z.ZodMiniType<PathAllowListSettings> = z.strictObject(pathAllowListShape);

const fileListSchema = z.readonly(z.array(nonEmptyStringSchema));
const requiredFilesGlobalSchema: z.ZodMiniType<EnabledSettings & RequiredFilesSettings> = z.strictObject({
    enabled: z.boolean(),
    files: z.optional(fileListSchema)
});
const requiredFilesPerPackageSchema: z.ZodMiniType<RequiredFilesSettings> = z.strictObject({
    files: z.optional(fileListSchema)
});

const byteLimitSchema = z.number().check(z.int(), z.nonnegative());
const maximumBundleSizeGlobalSchema: z.ZodMiniType<EnabledSettings & SizeLimitSettings> = z.strictObject({
    enabled: z.boolean(),
    bytes: z.optional(byteLimitSchema)
});
const maximumBundleSizePerPackageSchema: z.ZodMiniType<SizeLimitSettings> = z.strictObject({
    bytes: z.optional(byteLimitSchema)
});

const declarationModeValues = [ 'all', 'exports-graph' ] as const;
export type DeclarationMode = typeof declarationModeValues[number];
type TypeScriptIntegritySettings = EnabledSettings & { readonly declarations?: DeclarationMode | undefined; };
const typeScriptIntegrityGlobalSchema: z.ZodMiniType<TypeScriptIntegritySettings> = z.strictObject({
    enabled: z.boolean(),
    declarations: z.optional(z.enum(declarationModeValues))
});

export const typeScriptIntegritySchemas = {
    name: 'typeScriptIntegrity',
    globalSchema: typeScriptIntegrityGlobalSchema,
    perPackageSchema: emptyPerPackageSchema,
    requiresPublishedPackages: true
} as const;

export const nodeEngineCompatibilitySchemas = {
    name: 'nodeEngineCompatibility',
    globalSchema: enabledOnlyGlobalSchema,
    perPackageSchema: emptyPerPackageSchema,
    requiresPublishedPackages: true
} as const;

export const checkRuleSchemas = {
    typeScriptIntegrity: typeScriptIntegritySchemas,
    noDuplicatedFiles: {
        name: 'noDuplicatedFiles',
        globalSchema: pathAllowListGlobalSchema,
        perPackageSchema: pathAllowListPerPackageSchema
    },
    requiredFiles: {
        name: 'requiredFiles',
        globalSchema: requiredFilesGlobalSchema,
        perPackageSchema: requiredFilesPerPackageSchema
    },
    maximumBundleSize: {
        name: 'maximumBundleSize',
        globalSchema: maximumBundleSizeGlobalSchema,
        perPackageSchema: maximumBundleSizePerPackageSchema
    },
    noUnusedBundleDependencies: {
        name: 'noUnusedBundleDependencies',
        globalSchema: enabledOnlyGlobalSchema,
        perPackageSchema: emptyPerPackageSchema
    },
    noDevelopmentDependencyImports: {
        name: 'noDevelopmentDependencyImports',
        globalSchema: enabledOnlyGlobalSchema,
        perPackageSchema: emptyPerPackageSchema
    },
    uniqueTargetPaths: {
        name: 'uniqueTargetPaths',
        globalSchema: enabledOnlyGlobalSchema,
        perPackageSchema: emptyPerPackageSchema
    },
    noSideEffects: {
        name: 'noSideEffects',
        globalSchema: pathAllowListGlobalSchema,
        perPackageSchema: pathAllowListPerPackageSchema
    },
    noUnexposedExecutables: {
        name: 'noUnexposedExecutables',
        globalSchema: enabledOnlyGlobalSchema,
        perPackageSchema: emptyPerPackageSchema,
        requiresPublishedPackages: true
    },
    nodeEngineCompatibility: nodeEngineCompatibilitySchemas
} as const;
