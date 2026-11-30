import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createReadOnlyRegistryClient, withRegistryServer } from './registry-server-test-support.ts';

const emptyIntegrity = { integrity: undefined, shasum: undefined } as const;

suite('registry tarball redirects', function () {
    test('rejects a redirect to another port before making an authenticated request there', async function () {
        const receivedAuthorization: (string | undefined)[] = [];
        await withRegistryServer(function (request, response) {
            receivedAuthorization.push(request.headers.authorization);
            response.end('artifact');
        }, async function (otherRegistry) {
            await withRegistryServer(function (_request, response) {
                response.writeHead(302, { location: `${otherRegistry}artifact` });
                response.end();
            }, async function (registryAddress) {
                await assert.rejects(
                    createReadOnlyRegistryClient().fetchTarball(`${registryAddress}artifact`, emptyIntegrity, {
                        registryAddress,
                        authentication: { type: 'bearer-token', token: 'audit-sentinel' }
                    }),
                    /differs from the configured registry origin/u
                );
            });
        });
        assert.deepStrictEqual(receivedAuthorization, []);
    });

    test('follows a relative redirect within the registry and retains basic authentication', async function () {
        const receivedAuthorization: (string | undefined)[] = [];
        await withRegistryServer(function (request, response) {
            receivedAuthorization.push(request.headers.authorization);
            if (request.url === '/start') {
                response.writeHead(307, { location: '/artifact' });
                response.end();
                return;
            }
            response.end('artifact');
        }, async function (registryAddress) {
            const artifact = await createReadOnlyRegistryClient().fetchTarball(
                `${registryAddress}start`,
                emptyIntegrity,
                {
                    registryAddress,
                    authentication: { type: 'basic', username: 'reader', password: 'secret' }
                }
            );
            assert.deepStrictEqual(artifact, Buffer.from('artifact'));
        });
        const authorization = `Basic ${Buffer.from('reader:secret').toString('base64')}`;
        assert.deepStrictEqual(receivedAuthorization, [ authorization, authorization ]);
    });
});
