import type { ProxyAgent } from 'proxy-agent';
import { npmRegistryAddress } from '../../common/npm-registry.ts';
import type { Clock } from '../../common/clock.ts';
import { createRegistryAgent, type RegistryProxyResolver } from './registry-agent.ts';
import type {
    NpmFetchOptions,
    RegistryAddressOptions
} from './registry-authentication-configuration.ts';

type RegistryTransportOptions = {
    readonly agent: ProxyAgent;
    readonly signal: AbortSignal;
};

type RegistryRequestOptions = Readonly<Record<string, unknown>> & RegistryAddressOptions;
type TransportedRegistryRequest = RegistryRequestOptions & RegistryTransportOptions;
type TransportDependencies = {
    readonly resolveProxy: RegistryProxyResolver;
    readonly clock: Clock;
};
type RegistryJavaScriptObjectNotationDependencies = TransportDependencies & {
    readonly npmFetch: (address: string, options: TransportedRegistryRequest) => Promise<RegistryResponse>;
};
type RegistryResponse = {
    readonly body: unknown;
};

const requestTimeoutMilliseconds = 300_000;
const maximumMetadataBytes = 33_554_432;

function isResponseStream(body: unknown): body is AsyncIterable<unknown> {
    return typeof body === 'object' && body !== null && Reflect.has(body, Symbol.asyncIterator);
}

function assertMetadataChunk(chunk: unknown, receivedBytes: number): asserts chunk is Uint8Array {
    if (!(chunk instanceof Uint8Array)) {
        throw new TypeError('Registry response contains an invalid body chunk');
    }
    if (receivedBytes + chunk.byteLength > maximumMetadataBytes) {
        throw new Error(`Registry metadata exceeds ${maximumMetadataBytes} bytes`);
    }
}

async function readRegistryJavaScriptObjectNotation(response: RegistryResponse): Promise<unknown> {
    if (!isResponseStream(response.body)) {
        throw new Error('Registry response is missing a readable body');
    }
    const chunks: Uint8Array[] = [];
    let receivedBytes = 0;
    for await (const chunk of response.body) {
        assertMetadataChunk(chunk, receivedBytes);
        receivedBytes += chunk.byteLength;
        chunks.push(chunk);
    }
    return JSON.parse(Buffer.concat(chunks, receivedBytes).toString('utf8')) as unknown;
}

export async function withRegistryTransport<TResult>(
    dependencies: TransportDependencies,
    options: RegistryRequestOptions,
    request: (options: TransportedRegistryRequest) => Promise<TResult>
): Promise<TResult> {
    const registry = options.registry ?? npmRegistryAddress;
    const agent = createRegistryAgent(registry, dependencies.resolveProxy);
    const controller = new AbortController();
    const timeout = dependencies.clock.setTimeout(function () {
        controller.abort(new Error(`Registry request exceeded ${requestTimeoutMilliseconds} ms`));
    }, requestTimeoutMilliseconds);
    async function requestWithAbortOnFailure(): Promise<TResult> {
        try {
            return await request({ ...options, agent, signal: controller.signal });
        } catch (error) {
            controller.abort(error);
            throw error;
        }
    }
    try {
        return await requestWithAbortOnFailure();
    } finally {
        timeout[Symbol.dispose]();
        agent.destroy();
    }
}

type RegistryJavaScriptObjectNotationFetch = {
    readonly javaScriptObjectNotation: (address: string, options: NpmFetchOptions) => Promise<unknown>;
};

export function createRegistryJavaScriptObjectNotationFetch(
    dependencies: RegistryJavaScriptObjectNotationDependencies
): RegistryJavaScriptObjectNotationFetch {
    return {
        async javaScriptObjectNotation(address, options) {
            return withRegistryTransport(dependencies, options, async function (requestOptions) {
                return readRegistryJavaScriptObjectNotation(await dependencies.npmFetch(address, requestOptions));
            });
        }
    };
}
