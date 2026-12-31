import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';
import { mainPackageManifestSchema } from './main-package-manifest-schema.ts';

type OptionalCommonPackageSettingsShape = {
    readonly sourcesFolder: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly mainPackageManifest: z.ZodMiniOptional<typeof mainPackageManifestSchema>;
};

type RequiredCommonPackageSettingsShape = {
    readonly sourcesFolder: typeof nonEmptyStringSchema;
    readonly mainPackageManifest: typeof mainPackageManifestSchema;
};

type CommonPackageSettingsSourcesFolderRequiredShape = {
    readonly sourcesFolder: typeof nonEmptyStringSchema;
    readonly mainPackageManifest: z.ZodMiniOptional<typeof mainPackageManifestSchema>;
};

type CommonPackageSettingsMainPackageManifestRequiredShape = {
    readonly sourcesFolder: z.ZodMiniOptional<typeof nonEmptyStringSchema>;
    readonly mainPackageManifest: typeof mainPackageManifestSchema;
};

export const optionalCommonPackageSettingsSchema: z.ZodMiniObject<OptionalCommonPackageSettingsShape, z.core.$strict> =
    z.strictObject({
        sourcesFolder: z.optional(nonEmptyStringSchema),
        mainPackageManifest: z.optional(mainPackageManifestSchema)
    });

export const requiredCommonPackageSettingsSchema: z.ZodMiniObject<RequiredCommonPackageSettingsShape, z.core.$strict> =
    z.strictObject({
        sourcesFolder: nonEmptyStringSchema,
        mainPackageManifest: mainPackageManifestSchema
    });

export const commonPackageSettingsSourcesFolderRequiredSchema: z.ZodMiniObject<
    CommonPackageSettingsSourcesFolderRequiredShape,
    z.core.$strict
> = z.strictObject({
    sourcesFolder: nonEmptyStringSchema,
    mainPackageManifest: z.optional(mainPackageManifestSchema)
});

export const commonPackageSettingsMainPackageManifestRequiredSchema: z.ZodMiniObject<
    CommonPackageSettingsMainPackageManifestRequiredShape,
    z.core.$strict
> = z.strictObject({
    sourcesFolder: z.optional(nonEmptyStringSchema),
    mainPackageManifest: mainPackageManifestSchema
});
