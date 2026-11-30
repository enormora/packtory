import { describe, expect, test } from 'tstyche';
import type { RegistrySettings } from '../../configuration/registry-settings.ts';
import type { OpenIdentityConnectTokenExchanger } from './open-identity-connect-token-exchange.ts';
import type { AuthenticationResolution } from './registry-authentication-configuration.ts';
import type { RegistryClientDependencies } from './registry-client.ts';

type AuthenticatedRequest = Extract<AuthenticationResolution, { readonly authorization: string; }>;
type AnonymousRequest = Extract<AuthenticationResolution, { readonly authorization: undefined; }>;

describe('metadata authentication', function () {
    test('only an anonymous request can supply a retry', function () {
        expect<AuthenticatedRequest['retry']>().type.toBe<undefined>();
        expect<ReturnType<NonNullable<AnonymousRequest['retry']>>>().type.toBe<AuthenticatedRequest>();
    });

    test('request options agree with the authentication state', function () {
        expect<AnonymousRequest['options']>().type.not.toBeAssignableFrom<{
            readonly forceAuth: { readonly token: string; };
        }>();
        expect<AuthenticatedRequest['options']>().type.not.toBeAssignableFrom<{ readonly registry: string; }>();
        type WriteOptions = Awaited<ReturnType<OpenIdentityConnectTokenExchanger['resolveWriteAuthenticationOptions']>>;
        expect<WriteOptions['forceAuth']>().type.toBe<AuthenticatedRequest['options']['forceAuth']>();
        expect<AuthenticatedRequest['options']['forceAuth']>().type.not.toBeAssignableFrom<{
            readonly token: string;
            readonly _auth: string;
        }>();
    });
});

test('typed publish options require a string registry address when supplied', function () {
    type PublishArguments = Readonly<Parameters<RegistryClientDependencies['publish']>>;
    type NumericRegistryCall = readonly [
        manifest: PublishArguments[0],
        tarball: PublishArguments[1],
        options: { readonly registry: number; }
    ];
    expect<PublishArguments>().type.not.toBeAssignableFrom<NumericRegistryCall>();
});

test('registry authentication cannot mix direct credentials with a separate publish strategy', function () {
    expect<RegistrySettings['authentication']>().type.not.toBeAssignableFrom<{
        readonly type: 'bearer-token';
        readonly token: string;
        readonly publish: { readonly type: 'bearer-token'; readonly token: string; };
    }>();
});
