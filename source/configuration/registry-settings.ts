import { z } from 'zod/mini';
import { nonEmptyStringSchema } from './base-validations.ts';

const bearerTokenAuthenticationSchema = z.readonly(
    z.strictObject({
        type: z.literal('bearer-token'),
        token: nonEmptyStringSchema
    })
);

const basicAuthenticationSchema = z.readonly(
    z.strictObject({
        type: z.literal('basic'),
        username: nonEmptyStringSchema,
        password: nonEmptyStringSchema,
        email: z.optional(nonEmptyStringSchema)
    })
);

const npmOpenIdentityConnectAuthenticationFields = {
    type: z.literal('npm-open-identity-connect'),
    provider: z.optional(z.enum([ 'automatic', 'github-actions', 'environment' ])),
    identityTokenEnvironmentVariable: z.optional(nonEmptyStringSchema)
};
const npmOpenIdentityConnectAuthenticationSchema = z.readonly(
    z.strictObject(npmOpenIdentityConnectAuthenticationFields)
);

const publishAuthenticationStrategySchema = z.discriminatedUnion('type', [
    bearerTokenAuthenticationSchema,
    basicAuthenticationSchema,
    npmOpenIdentityConnectAuthenticationSchema
]);

const metadataAuthenticationStrategySchema = z.discriminatedUnion('type', [
    bearerTokenAuthenticationSchema,
    basicAuthenticationSchema
]);

const metadataAuthenticationModeSchema = z.union([
    z.literal('automatic'),
    z.literal('anonymous'),
    z.literal('inherit-publish-authentication'),
    metadataAuthenticationStrategySchema
]);

const expandedAuthenticationSchema = z.readonly(
    z.strictObject({
        publish: publishAuthenticationStrategySchema,
        metadata: z.optional(metadataAuthenticationModeSchema)
    })
);

const authenticationConfigurationSchema = z.union([
    z.readonly(publishAuthenticationStrategySchema),
    expandedAuthenticationSchema
]);

export const registrySettingsSchema: z.ZodMiniType<RegistrySettings> = z.readonly(
    z.strictObject({
        registryAddress: z.optional(nonEmptyStringSchema),
        authentication: z.optional(authenticationConfigurationSchema)
    })
);

type BearerTokenAuthentication = {
    readonly type: 'bearer-token';
    readonly token: string;
};
type BasicAuthentication = {
    readonly type: 'basic';
    readonly username: string;
    readonly password: string;
    readonly email?: string | undefined;
};
export type NpmOpenIdentityConnectPublishAuthentication = {
    readonly type: 'npm-open-identity-connect';
    readonly provider?: 'automatic' | 'environment' | 'github-actions' | undefined;
    readonly identityTokenEnvironmentVariable?: string | undefined;
};

export type MetadataAuthenticationStrategy = BasicAuthentication | BearerTokenAuthentication;
export type PublishAuthenticationStrategy =
    MetadataAuthenticationStrategy |
    NpmOpenIdentityConnectPublishAuthentication;
export type MetadataAuthenticationMode =
    MetadataAuthenticationStrategy |
    'anonymous' |
    'automatic' |
    'inherit-publish-authentication';
type DirectRegistryAuthentication = PublishAuthenticationStrategy & {
    readonly publish?: never;
    readonly metadata?: never;
};

type ExpandedRegistryAuthentication = {
    readonly type?: never;
    readonly publish: PublishAuthenticationStrategy;
    readonly metadata?: MetadataAuthenticationMode | undefined;
};

type RegistryAuthentication = DirectRegistryAuthentication | ExpandedRegistryAuthentication;

export type RegistrySettings = {
    readonly registryAddress?: string | undefined;
    readonly authentication?: RegistryAuthentication | undefined;
};
