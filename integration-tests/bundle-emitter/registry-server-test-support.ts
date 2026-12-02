import assert from 'node:assert';
import { once } from 'node:events';
import { createServer, type RequestListener } from 'node:http';
import npmFetch from 'npm-registry-fetch';
import { createRegistryClient, type RegistryClient } from '../../source/bundle-emitter/registry/registry-client.ts';
import { createClock } from '../../source/common/clock.ts';

export function createReadOnlyRegistryClient(): RegistryClient {
    return createRegistryClient({
        npmFetch: {
            async javaScriptObjectNotation(address, options) {
                return npmFetch.json(address, options);
            }
        },
        fetch,
        async publish() {
            throw new Error('Publishing is outside this test');
        },
        async resolveIdentifierToken() {
            throw new Error('OIDC is outside this test');
        },
        clock: createClock()
    });
}

export async function withRegistryServer(
    handleRequest: RequestListener,
    run: (registryAddress: string) => Promise<void>
): Promise<void> {
    const server = createServer(handleRequest);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object');
    try {
        await run(`http://127.0.0.1:${address.port}/`);
    } finally {
        server.closeAllConnections();
        await new Promise<void>(function (resolve, reject) {
            server.close(function (error) {
                if (error !== undefined) {
                    reject(error);
                    return;
                }
                resolve();
            });
        });
    }
}
