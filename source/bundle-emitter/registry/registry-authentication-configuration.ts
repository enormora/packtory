import type _npmFetch from 'npm-registry-fetch';
import type {
    MetadataAuthenticationMode,
    MetadataAuthenticationStrategy,
    PublishAuthenticationStrategy,
    RegistrySettings
} from '../../configuration/registry-settings.ts';

type NpmRegistryAddress = 'https://registry.npmjs.org/';
export const npmRegistryAddress: NpmRegistryAddress = 'https://registry.npmjs.org/';

export type NpmFetchOptions = Readonly<NonNullable<Parameters<typeof _npmFetch>[1]>>;
export type RegistryAddressOptions = Pick<NpmFetchOptions, 'registry'>;

type BasicAuthentication = { readonly _auth: string; readonly token?: never; };
type TokenAuthentication = { readonly token: string; readonly _auth?: never; };
type ForcedAuthentication = BasicAuthentication | TokenAuthentication;

type AuthenticatedFetchOptions = NpmFetchOptions & { readonly forceAuth: ForcedAuthentication; };
type AnonymousFetchOptions = NpmFetchOptions & { readonly forceAuth?: never; };

export type AuthenticatedRequest = {
    readonly authorization: string;
    readonly retry: undefined;
    readonly options: AuthenticatedFetchOptions;
};

type AnonymousRequest = {
    readonly authorization: undefined;
    readonly retry: (() => AuthenticatedRequest) | undefined;
    readonly options: AnonymousFetchOptions;
};

export type AuthenticationResolution = AnonymousRequest | AuthenticatedRequest;

export function resolveRegistryAddress(registrySettings: Readonly<RegistrySettings>): string | undefined {
    return registrySettings.registryAddress;
}

export function isNpmRegistry(registry: string | undefined): boolean {
    const resolvedRegistryAddress = new URL(registry ?? npmRegistryAddress);
    return resolvedRegistryAddress.href === npmRegistryAddress;
}

const publishAuthenticationRequiredErrorMessage = 'registrySettings.authentication must be configured to publish.';

export function resolvePublishAuthentication(
    registrySettings: Readonly<RegistrySettings>
): PublishAuthenticationStrategy {
    const { authentication } = registrySettings;
    if (authentication === undefined) {
        throw new Error(publishAuthenticationRequiredErrorMessage);
    }
    return authentication.publish ?? authentication;
}

export function createBaseOptions(registrySettings: Readonly<RegistrySettings>): AnonymousFetchOptions {
    return {
        alwaysAuth: true,
        registry: resolveRegistryAddress(registrySettings)
    };
}

export function buildAuthenticationOptions(
    authentication: MetadataAuthenticationStrategy,
    registrySettings: Readonly<RegistrySettings>
): AuthenticatedRequest {
    const options = createBaseOptions(registrySettings);

    if (authentication.type === 'bearer-token') {
        return {
            authorization: `Bearer ${authentication.token}`,
            retry: undefined,
            options: {
                ...options,
                forceAuth: {
                    token: authentication.token
                }
            }
        };
    }

    const encodedCredentials = Buffer.from(`${authentication.username}:${authentication.password}`).toString('base64');
    return {
        authorization: `Basic ${encodedCredentials}`,
        retry: undefined,
        options: {
            ...options,
            forceAuth: {
                _auth: encodedCredentials
            },
            ...authentication.email === undefined ? undefined : { email: authentication.email }
        }
    };
}

function createAnonymousAuthenticationResolution(
    registrySettings: Readonly<RegistrySettings>,
    retry: AnonymousRequest['retry']
): AnonymousRequest {
    return { authorization: undefined, retry, options: createBaseOptions(registrySettings) };
}

function resolveInheritedMetadataAuthentication(
    publishAuthentication: PublishAuthenticationStrategy,
    registrySettings: Readonly<RegistrySettings>
): AuthenticationResolution {
    return publishAuthentication.type === 'npm-open-identity-connect'
        ? createAnonymousAuthenticationResolution(registrySettings, undefined)
        : buildAuthenticationOptions(publishAuthentication, registrySettings);
}

function resolveMetadataAuthenticationFromMode(
    metadataMode: MetadataAuthenticationMode | undefined,
    publishAuthentication: PublishAuthenticationStrategy,
    registrySettings: Readonly<RegistrySettings>
): AuthenticationResolution {
    if (metadataMode === 'automatic') {
        const retry = publishAuthentication.type === 'npm-open-identity-connect'
            ? undefined
            : function () {
                return buildAuthenticationOptions(publishAuthentication, registrySettings);
            };
        return createAnonymousAuthenticationResolution(registrySettings, retry);
    }
    if (metadataMode === 'anonymous') {
        return createAnonymousAuthenticationResolution(registrySettings, undefined);
    }
    if (typeof metadataMode === 'object') {
        return buildAuthenticationOptions(metadataMode, registrySettings);
    }
    return resolveInheritedMetadataAuthentication(publishAuthentication, registrySettings);
}

export function resolveMetadataAuthenticationOptions(
    registrySettings: Readonly<RegistrySettings>
): AuthenticationResolution {
    const { authentication } = registrySettings;
    if (authentication === undefined) {
        return createAnonymousAuthenticationResolution(registrySettings, undefined);
    }
    if (authentication.publish !== undefined) {
        return resolveMetadataAuthenticationFromMode(authentication.metadata, authentication.publish, registrySettings);
    }
    return resolveInheritedMetadataAuthentication(authentication, registrySettings);
}

export function resolveStageListingAuthenticationOptions(
    registrySettings: Readonly<RegistrySettings>
): AuthenticationResolution {
    const { authentication } = registrySettings;
    if (authentication === undefined) {
        throw new Error(publishAuthenticationRequiredErrorMessage);
    }

    const { publish, metadata } = authentication.publish === undefined
        ? { publish: authentication, metadata: undefined }
        : authentication;

    if (typeof metadata === 'object') {
        return buildAuthenticationOptions(metadata, registrySettings);
    }

    if (publish.type === 'npm-open-identity-connect') {
        const message = 'npm staged publishing with automatic versioning requires token-based metadata auth ' +
            'when publish auth uses npm-oidc';
        throw new Error(message);
    }

    return buildAuthenticationOptions(publish, registrySettings);
}
