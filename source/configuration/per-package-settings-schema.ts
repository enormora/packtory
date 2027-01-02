import { z } from 'zod/mini';
import { checksPerPackageSchema } from './checks-schema.ts';
import { nonEmptyStringSchema } from './base-validations.ts';
import type { ParsedPackageConfiguration } from './configuration.ts';
import { versioningSettingsSchema } from './versioning-settings.ts';

type DependenciesSchema = Readonly<z.ZodMiniOptional<z.ZodMiniReadonly<z.ZodMiniArray<typeof nonEmptyStringSchema>>>>;

type PerPackageSettingsFields = {
    readonly name: typeof nonEmptyStringSchema;
    readonly exportPackageManifest: z.ZodMiniOptional<z.ZodMiniLiteral<true>>;
    readonly versioning: z.ZodMiniOptional<z.ZodMiniType<NonNullable<ParsedPackageConfiguration['versioning']>>>;
    readonly bundleDependencies: DependenciesSchema;
    readonly bundlePeerDependencies: DependenciesSchema;
    readonly checks: z.ZodMiniOptional<typeof checksPerPackageSchema>;
};

export const perPackageSettingsShape: PerPackageSettingsFields = {
    name: nonEmptyStringSchema,
    exportPackageManifest: z.optional(z.literal(true)),
    versioning: z.optional(versioningSettingsSchema),
    bundleDependencies: z.optional(z.readonly(z.array(nonEmptyStringSchema))),
    bundlePeerDependencies: z.optional(z.readonly(z.array(nonEmptyStringSchema))),
    checks: z.optional(checksPerPackageSchema)
} as const;
