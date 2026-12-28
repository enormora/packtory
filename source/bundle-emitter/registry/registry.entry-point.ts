import { publish } from 'libnpmpublish';
import npmFetch from 'npm-registry-fetch';
import { getProxyForUrl as getProxyForAddress } from 'proxy-from-env';
import type { Clock } from '../../common/clock.ts';
import {
    createNpmOpenIdentityConnectIdentifierTokenResolver,
    type NpmOpenIdentityConnectIdentifierTokenResolverDependencies
} from '../../npm-open-identity-connect-identifier-token-resolver.ts';
import { createRegistryClient, type RegistryClient as RegistryClientContract } from './registry-client.ts';
import {
    createRegistryJavaScriptObjectNotationFetch,
    withRegistryTransport
} from './registry-transport.ts';

export type RegistryClient = RegistryClientContract;

type NpmRegistryClientOptions = {
    readonly clock: Clock;
    readonly getEnvironmentVariable:
        NpmOpenIdentityConnectIdentifierTokenResolverDependencies['getEnvironmentVariable'];
    readonly promptForOneTimePassword: (() => Promise<string | undefined>) | undefined;
};

export function createNpmRegistryClient(options: NpmRegistryClientOptions): RegistryClient {
    const { clock, getEnvironmentVariable, promptForOneTimePassword } = options;
    return createRegistryClient({
        npmFetch: createRegistryJavaScriptObjectNotationFetch({ npmFetch, resolveProxy: getProxyForAddress, clock }),
        async publish(manifest, tarData, publishOptions) {
            return withRegistryTransport(
                { resolveProxy: getProxyForAddress, clock },
                publishOptions ?? {},
                async function (requestOptions) {
                    return publish(manifest, tarData, requestOptions);
                }
            );
        },
        fetch,
        clock,
        resolveIdentifierToken: createNpmOpenIdentityConnectIdentifierTokenResolver({
            fetch,
            getEnvironmentVariable
        }),
        promptForOneTimePassword
    });
}
