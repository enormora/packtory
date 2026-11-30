import { zip as fflateZip, type FlateCallback } from 'fflate';
import type { ArchiveFileDescription } from '../file-manager/file-description.ts';

type ZipEntryOptions = {
    readonly os: number;
    readonly attrs: number;
    readonly mtime: number;
    readonly level: typeof maximumCompressionLevel;
};

type ZippableFileMap = Readonly<Record<string, [Uint8Array, ZipEntryOptions]>>;
type AsynchronousZipFunction = (
    data: ZippableFileMap,
    options: Readonly<Record<string, never>>,
    callback: FlateCallback
) => void;

export type ZipBuilder = {
    build: (fileDescriptions: readonly ArchiveFileDescription[]) => Promise<Buffer>;
};

const unixOperatingSystem = 3;
const executableUnixMode = 0o10_0755;
const nonExecutableUnixMode = 0o10_0644;
const highBytesScale = 65_536;
const maximumCompressionLevel = 9;
// 1980-01-01T12:00:00Z. Zip's DOS time format requires year >= 1980; the noon offset keeps
// `getFullYear()` at 1980 across all timezones. Kept as a plain literal so the module has no
// load-time side effects (tree-shake-friendly).
const staticFileModificationTimestamp = 315_576_000_000;

function externalAttributes(isExecutable: boolean): number {
    return (isExecutable ? executableUnixMode : nonExecutableUnixMode) * highBytesScale;
}

function buildFileEntry(payload: Uint8Array, isExecutable: boolean): [Uint8Array, ZipEntryOptions] {
    return [
        payload,
        {
            os: unixOperatingSystem,
            attrs: externalAttributes(isExecutable),
            mtime: staticFileModificationTimestamp,
            level: maximumCompressionLevel
        }
    ];
}

function toFileMap(fileDescriptions: readonly ArchiveFileDescription[]): ZippableFileMap {
    const fileMap: Record<string, [Uint8Array, ZipEntryOptions]> = {};
    const textEncoder = new TextEncoder();
    for (const { filePath, content, isExecutable } of fileDescriptions) {
        const bytes = typeof content === 'string' ? textEncoder.encode(content) : content;
        fileMap[filePath] = buildFileEntry(bytes, isExecutable);
    }
    return fileMap;
}

export function createZipBuilder(zip: AsynchronousZipFunction = fflateZip): ZipBuilder {
    return {
        async build(fileDescriptions) {
            const fileMap = toFileMap(fileDescriptions);
            const data = await new Promise<Uint8Array>(function (resolve, reject) {
                zip(fileMap, {}, function (error, zippedData) {
                    if (error === null) {
                        resolve(zippedData);
                        return;
                    }
                    reject(error);
                });
            });
            return Buffer.from(data);
        }
    };
}
