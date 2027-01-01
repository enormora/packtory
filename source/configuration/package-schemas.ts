import { z } from 'zod/mini';
import {
    commonPackageSettingsMainPackageManifestRequiredSchema,
    commonPackageSettingsSourcesFolderRequiredSchema,
    requiredCommonPackageSettingsSchema
} from './common-package-settings-schemas.ts';
import { optionalPackageSettingsSchema } from './optional-package-settings-schema.ts';
import { requirePackageEntries, type ParsedPackageEntrySettings } from './package-entry-settings.ts';
import { perPackageSettingsSchema } from './per-package-settings-schema.ts';

type PackageSettingsSchema<Common extends z.ZodMiniObject> = Readonly<
    z.ZodMiniObject<
        z.util.Extend<
            z.util.Extend<Common['shape'], z.util.Writeable<typeof optionalPackageSettingsSchema.shape>>,
            z.util.Writeable<typeof perPackageSettingsSchema.shape>
        >,
        Common['_zod']['config']
    >
>;

type PackageSchema<Common extends z.ZodMiniObject> = Readonly<z.ZodMiniReadonly<PackageSettingsSchema<Common>>>;

function packageSettingsSchema<Common extends z.ZodMiniObject>(commonSettings: Common): PackageSettingsSchema<Common> {
    return z.extend(z.extend(commonSettings, optionalPackageSettingsSchema.shape), perPackageSettingsSchema.shape);
}

function requireEntries<Package extends z.ZodMiniType<ParsedPackageEntrySettings>>(
    schema: Package
): z.ZodMiniReadonly<Package> {
    return z.readonly(schema.check(requirePackageEntries));
}

const partialRequiredCommonPackageSettingsSchema = z.partial(requiredCommonPackageSettingsSchema);

export const packageSchemaWithAllCommonSettings: PackageSchema<typeof requiredCommonPackageSettingsSchema> =
    requireEntries(packageSettingsSchema(requiredCommonPackageSettingsSchema));

export const packageSchemaWithPartialCommonSettings: PackageSchema<typeof partialRequiredCommonPackageSettingsSchema> =
    requireEntries(packageSettingsSchema(partialRequiredCommonPackageSettingsSchema));

export const packageSchemaWithMandatorySourcesFolder: PackageSchema<
    typeof commonPackageSettingsSourcesFolderRequiredSchema
> = requireEntries(packageSettingsSchema(commonPackageSettingsSourcesFolderRequiredSchema));

export const packageSchemaWithMandatoryMainPackageManifest: PackageSchema<
    typeof commonPackageSettingsMainPackageManifestRequiredSchema
> = requireEntries(packageSettingsSchema(commonPackageSettingsMainPackageManifestRequiredSchema));
