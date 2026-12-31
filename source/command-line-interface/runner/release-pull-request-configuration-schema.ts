import { z } from 'zod/mini';
import {
    configurationWithRegistryAndPackageSourcesSchema,
    packtoryConfigurationSchema
} from '../../configuration/packtory-configuration-schema.ts';
import { releasePullRequestSettingsSchema } from './release-pull-request-settings.ts';

const releasePullRequestConfigurationContainerSchema = z.readonly(
    z.object({ releasePullRequest: z.optional(releasePullRequestSettingsSchema) })
);
export const commandLineInterfacePacktoryConfigurationSchema = z.intersection(
    packtoryConfigurationSchema,
    releasePullRequestConfigurationContainerSchema
);

export const releasePullRequestWithSourcesSchema = z.intersection(
    configurationWithRegistryAndPackageSourcesSchema,
    releasePullRequestConfigurationContainerSchema
);

export type ReleasePullRequestConfigurationContainer = z.infer<typeof releasePullRequestConfigurationContainerSchema>;
export type CommandLineInterfacePacktoryConfiguration = Readonly<
    z.infer<typeof commandLineInterfacePacktoryConfigurationSchema>
>;
