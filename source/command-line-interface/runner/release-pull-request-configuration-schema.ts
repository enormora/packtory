import type { Except, NonEmptyTuple } from 'type-fest';
import { z } from 'zod/mini';
import type { AuthoredPackageLayout } from '../../configuration/configuration.ts';
import type { ParsedPackageEntrySettings } from '../../configuration/package-entry-settings.ts';
import {
    configurationWithRegistryAndPackageSourcesSchema,
    packtoryConfigurationSchema
} from '../../configuration/packtory-configuration-schema.ts';
import { releasePullRequestSettingsSchema } from './release-pull-request-settings.ts';

const releasePullRequestConfigurationContainerSchema = z.readonly(
    z.object({ releasePullRequest: z.optional(releasePullRequestSettingsSchema) })
);
export const commandLineInterfacePacktoryConfigurationSchema: z.ZodMiniIntersection<
    typeof packtoryConfigurationSchema,
    typeof releasePullRequestConfigurationContainerSchema
> = z.intersection(packtoryConfigurationSchema, releasePullRequestConfigurationContainerSchema);

export const releasePullRequestWithSourcesSchema: z.ZodMiniIntersection<
    typeof configurationWithRegistryAndPackageSourcesSchema,
    typeof releasePullRequestConfigurationContainerSchema
> = z.intersection(configurationWithRegistryAndPackageSourcesSchema, releasePullRequestConfigurationContainerSchema);

export type ReleasePullRequestConfigurationContainer = z.infer<typeof releasePullRequestConfigurationContainerSchema>;
export type CommandLineInterfacePacktoryConfiguration = Readonly<
    z.infer<typeof commandLineInterfacePacktoryConfigurationSchema>
>;

type AuthoredPackage<Package> =
    AuthoredPackageLayout &
    Except<Package, Extract<keyof Package, keyof ParsedPackageEntrySettings>>;

type AuthoredConfiguration<Configuration> = Configuration extends { readonly packages: readonly (infer Package)[]; }
    ? Except<Configuration, 'packages'> & { readonly packages: NonEmptyTuple<AuthoredPackage<Package>>; }
    : never;

export type CommandLineInterfaceConfigurationInput = AuthoredConfiguration<CommandLineInterfacePacktoryConfiguration>;
