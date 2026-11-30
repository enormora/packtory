import { z } from 'zod/mini';
import type { $ZodType } from 'zod/v4/core';
import type { PacktoryConfiguration, PacktoryConfigurationSettings } from './configuration.ts';
import { registrySettingsSchema } from './registry-settings.ts';
import {
    configurationWithPackageSourcesSchema,
    packtoryConfigurationWithoutRegistrySchema
} from './packtory-configuration-without-registry-schema.ts';

type PacktoryConfigurationSchema = Readonly<
    z.ZodMiniIntersection<
        z.ZodMiniObject<
            z.util.Writeable<{ readonly registrySettings: z.ZodMiniOptional<typeof registrySettingsSchema>; }>
        >,
        typeof packtoryConfigurationWithoutRegistrySchema
    >
>;

const configurationRegistrySchema = z.object({
    registrySettings: z.optional(registrySettingsSchema)
});

export const packtoryConfigurationSchema: PacktoryConfigurationSchema = z.intersection(
    configurationRegistrySchema,
    packtoryConfigurationWithoutRegistrySchema
);

type ConfigurationWithRegistryAndPackageSources = z.output<typeof configurationWithPackageSourcesSchema> & {
    readonly settings: PacktoryConfigurationSettings & Pick<PacktoryConfiguration, 'registrySettings'>;
};

export const configurationWithRegistryAndPackageSourcesSchema: $ZodType<ConfigurationWithRegistryAndPackageSources> = z
    .pipe(
        z.intersection(configurationRegistrySchema, configurationWithPackageSourcesSchema),
        z.transform(function (decoded) {
            const { settings, packagesWithSources, ...registry } = decoded;
            return { settings: { ...settings, ...registry }, packagesWithSources };
        })
    );
