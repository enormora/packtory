import zlib from 'node:zlib';
import tar, { type Pack } from 'tar-stream';
import type { ArchiveFileDescription } from '../file-manager/file-description.ts';
import { collectGzippedPack } from './gzipped-pack.ts';

export type TarballBuilder = {
    build: (fileDescriptions: readonly ArchiveFileDescription[]) => Promise<Buffer>;
};

const staticFileModificationTime = new Date(0);
const executableFileMode = 493;
const nonExecutableFileMode = 420;

export function createTarballBuilder(createGzip: typeof zlib.createGzip = zlib.createGzip): TarballBuilder {
    function addEntry(pack: Pack, filePath: string, isExecutable: boolean, payload: Buffer | string): void {
        const entry = pack.entry(
            {
                name: filePath,
                mtime: staticFileModificationTime,
                mode: isExecutable ? executableFileMode : nonExecutableFileMode
            },
            payload
        );
        entry.end(undefined);
    }

    return {
        async build(fileDescriptions) {
            const pack = tar.pack();
            for (const { filePath, content, isExecutable } of fileDescriptions) {
                addEntry(pack, filePath, isExecutable, content);
            }
            pack.finalize();
            return collectGzippedPack(pack, createGzip({ level: 9 }));
        }
    };
}
