import type { Gzip } from 'node:zlib';
import { expect, test } from 'tstyche';
import type { collectGzippedPack } from './gzipped-pack.ts';

type NumericChunkProducer = {
    readonly pipe: (gzip: Gzip) => AsyncIterable<number>;
};
type CollectNumericChunks = (pack: NumericChunkProducer, gzip: Gzip) => Promise<Buffer>;

test('a gzip pack must emit text or bytes', function () {
    expect<typeof collectGzippedPack>().type.not.toBeAssignableTo<CollectNumericChunks>();
});
