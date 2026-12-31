import path from 'node:path';
import { z } from 'zod/mini';
import type { FileSystemHost, RuntimeDirEntry } from 'ts-morph';
import type { FileManager } from '../file-manager/file-manager.ts';
import { contentDigest } from '../common/value-fingerprint.ts';

const operations = [ 'readFile', 'fileExists', 'directoryExists', 'readDir', 'realpath' ] as const;
type Operation = typeof operations[number];
type CompilerInputShape = {
    readonly operation: z.ZodMiniEnum<{ readonly [TOperation in Operation]: TOperation; }>;
    readonly filePath: z.ZodMiniString<string>;
    readonly value: z.ZodMiniString<string>;
};
export const compilerInputsSchema: z.ZodMiniArray<z.ZodMiniObject<CompilerInputShape>> = z.array(z.object({
    operation: z.enum(operations),
    filePath: z.string(),
    value: z.string()
}));
export type CompilerInputs = Readonly<z.infer<typeof compilerInputsSchema>>;
type CompilerInput = Readonly<CompilerInputs[number]>;
export type CompilerInputObservation = {
    readonly fileSystemHost: FileSystemHost;
    readonly snapshot: () => CompilerInputs | null;
};
type DirectoryObservation = Readonly<Pick<RuntimeDirEntry, 'isDirectory' | 'isSymlink' | 'name'>>;

function directoryValue(entries: readonly DirectoryObservation[]): string {
    return JSON.stringify(
        entries
            .map(function ({ name, isDirectory, isSymlink }) {
                return { name, isDirectory, isSymlink };
            })
            .toSorted(function (left, right) {
                return left.name.localeCompare(right.name);
            })
    );
}

type RecordInput = (operation: Operation, filePath: string, value: string) => void;

function observedRead<TValue, TArguments extends readonly unknown[]>(
    record: RecordInput,
    operation: Operation,
    read: (filePath: string, ...readOptions: TArguments) => TValue,
    observe: (value: TValue, filePath: string) => void
): (filePath: string, ...readOptions: TArguments) => TValue {
    return function (filePath, ...readOptions) {
        try {
            const value = read(filePath, ...readOptions);
            observe(value, filePath);
            return value;
        } catch (error: unknown) {
            record(operation, filePath, 'unreadable');
            throw error;
        }
    };
}

function recordedDirectory(record: RecordInput, entries: readonly RuntimeDirEntry[], filePath: string): void {
    for (const entry of entries) {
        if (entry.isSymlink) {
            record('fileExists', entry.name, JSON.stringify(entry.isFile));
        }
    }
    record('readDir', filePath, directoryValue(entries));
}

/* eslint-disable node/no-sync -- ts-morph requires synchronous filesystem methods for compiler resolution. */
function createObservedHost(host: FileSystemHost, record: RecordInput, rejectReuse: () => void): FileSystemHost {
    function recordValue<TValue>(
        operation: Operation,
        serialize: (value: TValue) => string
    ): (value: TValue, filePath: string) => void {
        return function (value, filePath) {
            record(operation, filePath, serialize(value));
        };
    }

    const glob = host.globSync.bind(host);
    return {
        isCaseSensitive: host.isCaseSensitive.bind(host),
        getCurrentDirectory: host.getCurrentDirectory.bind(host),
        delete: host.delete.bind(host),
        deleteSync: host.deleteSync.bind(host),
        writeFile: host.writeFile.bind(host),
        writeFileSync: host.writeFileSync.bind(host),
        mkdir: host.mkdir.bind(host),
        mkdirSync: host.mkdirSync.bind(host),
        move: host.move.bind(host),
        moveSync: host.moveSync.bind(host),
        copy: host.copy.bind(host),
        copySync: host.copySync.bind(host),
        readFileSync: observedRead(
            record,
            'readFile',
            host.readFileSync.bind(host),
            recordValue('readFile', contentDigest)
        ),
        fileExistsSync: observedRead(
            record,
            'fileExists',
            host.fileExistsSync.bind(host),
            recordValue('fileExists', JSON.stringify)
        ),
        directoryExistsSync: observedRead(
            record,
            'directoryExists',
            host.directoryExistsSync.bind(host),
            recordValue('directoryExists', JSON.stringify)
        ),
        realpathSync: observedRead(
            record,
            'realpath',
            host.realpathSync.bind(host),
            recordValue('realpath', JSON.stringify)
        ),
        readDirSync: observedRead(
            record,
            'readDir',
            host.readDirSync.bind(host),
            recordedDirectory.bind(undefined, record)
        ),
        readFile: observedRead(record, 'readFile', host.readFile.bind(host), rejectReuse),
        fileExists: observedRead(record, 'fileExists', host.fileExists.bind(host), rejectReuse),
        directoryExists: observedRead(record, 'directoryExists', host.directoryExists.bind(host), rejectReuse),
        async glob(patterns) {
            rejectReuse();
            return host.glob(patterns);
        },
        globSync(patterns) {
            rejectReuse();
            return glob(patterns);
        }
    };
}

/* eslint-enable node/no-sync -- Synchronous calls are limited to the ts-morph host adapter. */

export function observeCompilerInputs(fileSystemHost: FileSystemHost): CompilerInputObservation {
    const inputs = new Map<string, CompilerInput>();
    let reusable = true;
    function record(operation: Operation, filePath: string, value: string): void {
        const key = `${operation}:${filePath}`;
        const previous = inputs.get(key);
        reusable = reusable && (previous === undefined || previous.value === value);
        inputs.set(key, { operation, filePath, value });
    }
    function rejectReuse(): void {
        reusable = false;
    }
    return {
        snapshot() {
            return reusable ? Array.from(inputs.values()) : null;
        },
        fileSystemHost: createObservedHost(fileSystemHost, record, rejectReuse)
    };
}

async function currentValue(fileManager: FileManager, input: CompilerInput): Promise<string> {
    const { operation, filePath } = input;
    if (operation === 'readFile') {
        return contentDigest(await fileManager.readFile(filePath));
    }
    if (operation === 'realpath') {
        return JSON.stringify(await fileManager.getRealPath(filePath));
    }
    if (operation === 'readDir') {
        const entries = await fileManager.listDirectoryEntries(filePath);
        return directoryValue(
            await Promise.all(entries.map(async function (entry) {
                const entryPath = path.join(filePath, entry.name);
                const target = entry.isSymbolicLink ? await fileManager.checkDirectory(entryPath) : undefined;
                return {
                    name: entryPath,
                    isDirectory: target?.exists === true ? target.isDirectory : entry.isDirectory,
                    isSymlink: entry.isSymbolicLink
                };
            }))
        );
    }
    const status = await fileManager.checkDirectory(filePath);
    return JSON.stringify(
        status.exists && (operation === 'directoryExists' ? status.isDirectory : !status.isDirectory)
    );
}

async function inputIsCurrent(fileManager: FileManager, input: CompilerInput): Promise<boolean> {
    try {
        return await currentValue(fileManager, input) === input.value;
    } catch {
        return input.value === 'unreadable';
    }
}

export async function compilerInputsAreCurrent(fileManager: FileManager, inputs: CompilerInputs): Promise<boolean> {
    for (const input of inputs) {
        if (!await inputIsCurrent(fileManager, input)) {
            return false;
        }
    }
    return true;
}
