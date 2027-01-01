import { z } from 'zod/mini';
import {
    commonPackageSettingsMainPackageManifestRequiredSchema,
    commonPackageSettingsSourcesFolderRequiredSchema,
    requiredCommonPackageSettingsSchema
} from './common-package-settings-schemas.ts';
import { optionalPackageSettingsSchema } from './optional-package-settings-schema.ts';
import {
    packageEntryFields,
    requirePackageEntries,
    type ParsedPackageEntrySettings
} from './package-entry-settings.ts';
import { perPackageSettingsShape } from './per-package-settings-schema.ts';

type PackageSettingsFields = typeof packageEntryFields & typeof perPackageSettingsShape;

type PackageSettingsSchema<Common extends z.ZodMiniObject> = Readonly<
    z.ZodMiniObject<
        z.util.Extend<
            z.util.Extend<Common['shape'], z.util.Writeable<typeof optionalPackageSettingsSchema.shape>>,
            z.util.Writeable<PackageSettingsFields>
        >,
        Common['_zod']['config']
    >
>;

type PackageSchema<Common extends z.ZodMiniObject> = Readonly<z.ZodMiniReadonly<PackageSettingsSchema<Common>>>;

function composePackageSettings<Common extends z.ZodMiniObject>(commonSettings: Common): PackageSettingsSchema<Common> {
    const packageSettingsFields: PackageSettingsFields = { ...perPackageSettingsShape, ...packageEntryFields };
    return z.extend(z.extend(commonSettings, optionalPackageSettingsSchema.shape), packageSettingsFields);
}

function requireEntries<Package extends z.ZodMiniType<ParsedPackageEntrySettings>>(
    schema: Package
): z.ZodMiniReadonly<Package> {
    return z.readonly(schema.check(requirePackageEntries));
}

const partialRequiredCommonPackageSettingsSchema = z.partial(requiredCommonPackageSettingsSchema);

export const packageSchemaWithAllCommonSettings: PackageSchema<typeof requiredCommonPackageSettingsSchema> =
    requireEntries(composePackageSettings(requiredCommonPackageSettingsSchema));

export const packageSchemaWithPartialCommonSettings: PackageSchema<typeof partialRequiredCommonPackageSettingsSchema> =
    requireEntries(composePackageSettings(partialRequiredCommonPackageSettingsSchema));

export const packageSchemaWithMandatorySourcesFolder: PackageSchema<
    typeof commonPackageSettingsSourcesFolderRequiredSchema
> = requireEntries(composePackageSettings(commonPackageSettingsSourcesFolderRequiredSchema));

export const packageSchemaWithMandatoryMainPackageManifest: PackageSchema<
    typeof commonPackageSettingsMainPackageManifestRequiredSchema
> = requireEntries(composePackageSettings(commonPackageSettingsMainPackageManifestRequiredSchema));
