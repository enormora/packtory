import { type FileSystemHost, InMemoryFileSystemHost } from 'ts-morph';

export function createInMemoryFileSystemHost(overrides: Readonly<Partial<FileSystemHost>>): FileSystemHost {
    const base: FileSystemHost = new InMemoryFileSystemHost();
    const host: FileSystemHost = { ...base, ...overrides };
    Object.setPrototypeOf(host, base);
    return host;
}

export function createDelegatingFileSystemHost(records: ReadonlyMap<string, string>): FileSystemHost {
    return createInMemoryFileSystemHost({
        async fileExists(filePath) {
            return records.has(filePath);
        },
        fileExistsSync(filePath) {
            return records.has(filePath);
        },
        async readFile(filePath) {
            return records.get(filePath) ?? '';
        },
        readFileSync(filePath) {
            return records.get(filePath) ?? '';
        }
    });
}
