import type { Gzip } from 'node:zlib';

const gzipHeaderOperatingSystemFieldIndex = 9;
const gzipHeaderOperatingSystemUnknown = 255;

type CompressedChunk = Uint8Array | string;

type GzipPack = {
    readonly pipe: (gzip: Gzip) => AsyncIterable<CompressedChunk>;
};

export async function collectGzippedPack(pack: GzipPack, gzip: Gzip): Promise<Buffer> {
    const chunks: Uint8Array[] = [];
    for await (const chunk of pack.pipe(gzip)) {
        chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
    }
    const output = Buffer.concat(chunks);
    output[gzipHeaderOperatingSystemFieldIndex] = gzipHeaderOperatingSystemUnknown;
    return output;
}
