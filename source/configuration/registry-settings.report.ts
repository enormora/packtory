import type {
    MetadataAuthenticationMode,
    PublishAuthenticationStrategy,
    RegistrySettings
} from './registry-settings.ts';

type RedactedValue = '[redacted]';
const redactedValue: RedactedValue = '[redacted]';

type RedactedBearerToken = {
    readonly type: 'bearer-token';
    readonly token: typeof redactedValue;
};

type RedactedBasicAuthentication = {
    readonly type: 'basic';
    readonly username: string;
    readonly password: typeof redactedValue;
    readonly email?: string;
};

type RedactedIdentityConnect = {
    readonly type: 'npm-open-identity-connect';
    readonly provider?: string;
    readonly identityTokenEnvironmentVariable?: string;
};

type RedactedAuthentication = RedactedBasicAuthentication | RedactedBearerToken | RedactedIdentityConnect;

function redactPublishAuthentication(authentication: PublishAuthenticationStrategy): RedactedAuthentication {
    if (authentication.type === 'bearer-token') {
        return { type: 'bearer-token', token: redactedValue };
    }
    if (authentication.type === 'basic') {
        return {
            type: 'basic',
            username: authentication.username,
            password: redactedValue,
            ...authentication.email === undefined ? {} : { email: authentication.email }
        };
    }
    return {
        type: 'npm-open-identity-connect',
        ...authentication.provider === undefined ? {} : { provider: authentication.provider },
        ...authentication.identityTokenEnvironmentVariable === undefined
            ? {}
            : { identityTokenEnvironmentVariable: authentication.identityTokenEnvironmentVariable }
    };
}

type RedactedMetadata = { readonly mode: Extract<MetadataAuthenticationMode, string>; } | {
    readonly strategy: RedactedAuthentication;
};
function redactMetadata(metadata: MetadataAuthenticationMode): RedactedMetadata {
    if (typeof metadata !== 'string') {
        return { strategy: redactPublishAuthentication(metadata) };
    }
    return { mode: metadata };
}

export type RedactedRegistrySettings = {
    readonly registryAddress?: string;
    readonly authentication?: RedactedAuthentication | {
        readonly publish: RedactedAuthentication;
        readonly metadata?: RedactedMetadata;
    };
};

function redactAuthentication(
    authentication: NonNullable<RegistrySettings['authentication']>
): NonNullable<RedactedRegistrySettings['authentication']> {
    if (authentication.publish !== undefined) {
        return {
            publish: redactPublishAuthentication(authentication.publish),
            ...authentication.metadata === undefined ? {} : { metadata: redactMetadata(authentication.metadata) }
        };
    }
    return redactPublishAuthentication(authentication);
}

export function redactRegistrySettings(settings: RegistrySettings): RedactedRegistrySettings {
    return {
        ...settings.registryAddress === undefined ? {} : { registryAddress: settings.registryAddress },
        ...settings.authentication === undefined
            ? {}
            : { authentication: redactAuthentication(settings.authentication) }
    };
}
