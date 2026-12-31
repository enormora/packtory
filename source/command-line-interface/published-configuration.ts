import { isPlainObject } from 'remeda';
import type {
    MetadataAuthenticationMode,
    NpmOpenIdentityConnectPublishAuthentication,
    PublishAuthenticationStrategy
} from '../configuration/registry-settings.ts';

const fieldNames = {
    registryUrl: 'registryAddress',
    auth: 'authentication',
    js: 'javaScript',
    mainPackageJson: 'mainPackageManifest',
    additionalPackageJsonAttributes: 'additionalPackageManifestAttributes',
    exportPackageJson: 'exportPackageManifest',
    maxBundleSize: 'maximumBundleSize',
    noDevDependencyImports: 'noDevelopmentDependencyImports',
    sbom: 'softwareBillOfMaterials',
    bins: 'executables',
    prLog: 'pullRequestLog',
    explicitBaseRef: 'explicitBaseReference',
    githubActionsCi: 'githubActionsContinuousIntegration',
    idTokenEnvVar: 'identityTokenEnvironmentVariable'
} as const;

type StrategyName =
    Extract<MetadataAuthenticationMode, string> |
    NonNullable<NpmOpenIdentityConnectPublishAuthentication['provider']> |
    PublishAuthenticationStrategy['type'];

type PublishedStrategyName = 'auto' | 'env' | 'inherit-publish-auth' | 'npm-oidc';

const strategyNames: Readonly<Record<PublishedStrategyName, StrategyName>> = {
    auto: 'automatic',
    env: 'environment',
    'inherit-publish-auth': 'inherit-publish-authentication',
    'npm-oidc': 'npm-open-identity-connect'
};

function isPublishedField(key: string): key is keyof typeof fieldNames {
    return Object.hasOwn(fieldNames, key);
}

function isPublishedStrategyName(value: unknown): value is PublishedStrategyName {
    return typeof value === 'string' && Object.hasOwn(strategyNames, value);
}

export function normalizePublishedConfiguration(value: unknown): unknown {
    function normalizeStrategy(fieldValue: unknown): unknown {
        return isPublishedStrategyName(fieldValue)
            ? strategyNames[fieldValue]
            : normalizePublishedConfiguration(fieldValue);
    }

    function normalizeNamedEntries(fieldValue: unknown): unknown {
        if (!isPlainObject(fieldValue)) {
            return normalizePublishedConfiguration(fieldValue);
        }
        return Object.fromEntries(
            Object.entries(fieldValue).map(function ([ name, entry ]) {
                return [ name, normalizePublishedConfiguration(entry) ];
            })
        );
    }

    function normalizeField(key: string, fieldValue: unknown): unknown {
        if ([ 'mainPackageManifest', 'additionalPackageManifestAttributes' ].includes(key)) {
            return fieldValue;
        }
        if ([ 'roots', 'paths' ].includes(key)) {
            return normalizeNamedEntries(fieldValue);
        }
        if ([ 'type', 'provider', 'metadata' ].includes(key)) {
            return normalizeStrategy(fieldValue);
        }
        return normalizePublishedConfiguration(fieldValue);
    }

    if (Array.isArray(value)) {
        return value.map(normalizePublishedConfiguration);
    }
    if (value === null || typeof value !== 'object') {
        return value;
    }
    return Object.fromEntries(
        Object.entries(value).map(function ([ key, field ]) {
            const fieldName = isPublishedField(key) ? fieldNames[key] : key;
            return [ fieldName, normalizeField(fieldName, field) ];
        })
    );
}
