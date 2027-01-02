import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';
import { mainPackageManifestSchema } from './main-package-manifest-schema.ts';
import type { MainPackageManifest } from './package-manifest.ts';

type OptionalSourceFolderSchema = Readonly<z.ZodMiniOptional<typeof nonEmptyStringSchema>>;
type ManifestSchema = Readonly<z.ZodMiniType<MainPackageManifest>>;
type OptionalManifestSchema = Readonly<z.ZodMiniOptional<ManifestSchema>>;

type SourceSettingsSchema<Folder extends z.ZodMiniType, Manifest extends z.ZodMiniType> = Readonly<
    z.ZodMiniObject<
        z.util.Writeable<{ readonly sourcesFolder: Folder; readonly mainPackageManifest: Manifest; }>,
        z.core.$strict
    >
>;

export const optionalCommonPackageSettingsSchema: SourceSettingsSchema<
    OptionalSourceFolderSchema,
    OptionalManifestSchema
> = z.strictObject({
    sourcesFolder: z.optional(nonEmptyStringSchema),
    mainPackageManifest: z.optional(mainPackageManifestSchema)
});

export const requiredCommonPackageSettingsSchema: SourceSettingsSchema<typeof nonEmptyStringSchema, ManifestSchema> =
    z.strictObject({
        sourcesFolder: nonEmptyStringSchema,
        mainPackageManifest: mainPackageManifestSchema
    });

export const commonPackageSettingsSourcesFolderRequiredSchema: SourceSettingsSchema<
    typeof nonEmptyStringSchema,
    OptionalManifestSchema
> = z.strictObject({
    sourcesFolder: nonEmptyStringSchema,
    mainPackageManifest: z.optional(mainPackageManifestSchema)
});

export const commonPackageSettingsMainPackageManifestRequiredSchema: SourceSettingsSchema<
    OptionalSourceFolderSchema,
    ManifestSchema
> = z.strictObject({
    sourcesFolder: z.optional(nonEmptyStringSchema),
    mainPackageManifest: mainPackageManifestSchema
});
