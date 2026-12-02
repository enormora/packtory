import type { NpmFetch } from '../bundle-emitter/registry/package-metadata-fetcher.ts';
import { fetchPackageTarball } from '../bundle-emitter/registry/package-tarball-fetcher.ts';
import type { TarballIntegrity } from '../bundle-emitter/registry/tarball-integrity.ts';
import type { RegistrySettings } from '../configuration/registry-settings.ts';
import { createFakeClock } from './fake-clock.ts';

export const registryTarballBytes = Buffer.from('tarball-bytes');

export async function fetchTarballForTest(
    fetchImplementation: typeof globalThis.fetch,
    address: string,
    integrity: TarballIntegrity,
    settings: RegistrySettings
): Promise<Buffer> {
    return fetchPackageTarball({ fetch: fetchImplementation, clock: createFakeClock() }, address, integrity, settings);
}

export function fakeNpmFetch(javaScriptObjectNotation: NpmFetch['javaScriptObjectNotation']): NpmFetch {
    return { javaScriptObjectNotation };
}
