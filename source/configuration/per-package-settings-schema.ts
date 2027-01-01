import { z } from 'zod/mini';
import { checksPerPackageSchema } from './checks-schema.ts';
import { nonEmptyStringSchema } from './base-validations.ts';
import { versioningSettingsSchema } from './versioning-settings.ts';

export const perPackageSettingsShape = {
    name: nonEmptyStringSchema,
    exportPackageManifest: z.optional(z.literal(true)),
    versioning: z.optional(versioningSettingsSchema),
    bundleDependencies: z.optional(z.readonly(z.array(nonEmptyStringSchema))),
    bundlePeerDependencies: z.optional(z.readonly(z.array(nonEmptyStringSchema))),
    checks: z.optional(checksPerPackageSchema)
} as const;
