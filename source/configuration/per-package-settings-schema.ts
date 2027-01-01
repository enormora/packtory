import { z } from 'zod/mini';
import { checksPerPackageSchema } from './checks-schema.ts';
import { nonEmptyStringSchema } from './base-validations.ts';
import { packageEntryFields, requirePackageEntries } from './package-entry-settings.ts';
import { versioningSettingsSchema } from './versioning-settings.ts';

const basePerPackageSettingsShape = {
    name: nonEmptyStringSchema,
    exportPackageManifest: z.optional(z.literal(true)),
    versioning: z.optional(versioningSettingsSchema),
    bundleDependencies: z.optional(z.readonly(z.array(nonEmptyStringSchema))),
    bundlePeerDependencies: z.optional(z.readonly(z.array(nonEmptyStringSchema))),
    checks: z.optional(checksPerPackageSchema)
} as const;

type PerPackageSettingsShape = typeof basePerPackageSettingsShape & typeof packageEntryFields;

const perPackageSettingsShape: PerPackageSettingsShape = {
    ...basePerPackageSettingsShape,
    ...packageEntryFields
} as const;

export const perPackageSettingsSchema: z.ZodMiniObject<PerPackageSettingsShape, z.core.$strict> = z
    .strictObject(perPackageSettingsShape)
    .check(requirePackageEntries);
