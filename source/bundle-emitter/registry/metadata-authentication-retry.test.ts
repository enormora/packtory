import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    resolveMetadataAuthenticationOptions,
    type AuthenticationResolution,
    type NpmFetchOptions
} from './registry-authentication-configuration.ts';
import { retryWithFallbackAuthentication } from './metadata-authentication-retry.ts';

const tokenAuthentication = { type: 'bearer-token', token: 'abc' } as const;

function anonymousRequest(): AuthenticationResolution {
    return resolveMetadataAuthenticationOptions({});
}

function automaticRequest(): AuthenticationResolution {
    return resolveMetadataAuthenticationOptions({
        authentication: { publish: tokenAuthentication, metadata: 'automatic' }
    });
}

function authenticationFailure(statusCode: number): Error & { readonly statusCode: number; } {
    return Object.assign(new Error(`HTTP ${statusCode}`), { statusCode });
}

async function expectRethrown(
    resolution: AuthenticationResolution,
    statusCode: number
): Promise<void> {
    let attempts = 0;
    try {
        await retryWithFallbackAuthentication(resolution, async function () {
            attempts += 1;
            throw authenticationFailure(statusCode);
        });
        assert.fail('Expected retryWithFallbackAuthentication() to throw but it did not');
    } catch (error: unknown) {
        assert.strictEqual((error as { readonly statusCode: number; }).statusCode, statusCode);
    }
    assert.strictEqual(attempts, 1);
}

suite('metadata-auth-retry', function () {
    test('retryWithFallbackAuthentication returns the run() result when it succeeds on the first attempt', async function () {
        const callOptions: NpmFetchOptions[] = [];

        const result = await retryWithFallbackAuthentication(
            anonymousRequest(),
            async function ({ options }) {
                callOptions.push(options);
                return 'ok' as const;
            }
        );

        assert.strictEqual(result, 'ok');
        assert.strictEqual(callOptions.length, 1);
    });

    test('retryWithFallbackAuthentication rethrows the error when retry is not allowed', async function () {
        await expectRethrown(anonymousRequest(), 401);
    });

    test('retryWithFallbackAuthentication rethrows non-auth failures even when retry is allowed', async function () {
        await expectRethrown(
            automaticRequest(),
            500
        );
    });

    test('retryWithFallbackAuthentication rethrows errors without statusCode unchanged when retry is allowed', async function () {
        const proxiedError = new Proxy(new Error('boom'), {
            has(target, property) {
                return property === 'statusCode' ? false : Reflect.has(target, property);
            },
            get(target, property, receiver) {
                if (property === 'statusCode') {
                    throw new Error('statusCode should not be read when it is absent');
                }

                const reflectedValue: unknown = Reflect.get(target, property, receiver);
                return reflectedValue;
            }
        });

        try {
            await retryWithFallbackAuthentication(
                automaticRequest(),
                async function () {
                    throw proxiedError;
                }
            );
            assert.fail('Expected retryWithFallbackAuthentication() to rethrow the original error');
        } catch (error: unknown) {
            assert.strictEqual(error, proxiedError);
        }
    });

    test('retryWithFallbackAuthentication retries with publish auth options on auth failure when retry is allowed', async function () {
        let attempts = 0;
        const callOptions: NpmFetchOptions[] = [];

        const result = await retryWithFallbackAuthentication(
            automaticRequest(),
            async function ({ options }) {
                callOptions.push(options);
                attempts += 1;
                if (attempts === 1) {
                    throw authenticationFailure(403);
                }
                return 'fallback' as const;
            }
        );

        assert.strictEqual(result, 'fallback');
        assert.strictEqual(attempts, 2);
        assert.partialDeepStrictEqual(callOptions[1], { forceAuth: { token: 'abc' } });
    });

    test('automatic metadata rethrows the original auth failure for npm-oidc publishing', async function () {
        await expectRethrown(
            resolveMetadataAuthenticationOptions({
                authentication: { publish: { type: 'npm-open-identity-connect' }, metadata: 'automatic' }
            }),
            401
        );
    });
});
