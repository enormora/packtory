export type FileOrFolderReadability = {
    readonly isReadable: boolean;
};

type DirectoryEntryKind = {
    readonly isDirectory: true;
    readonly isSymbolicLink: false;
};

type NonDirectoryEntryKind = {
    readonly isDirectory: false;
    readonly isSymbolicLink: boolean;
};

export type DirectoryEntry = { readonly name: string; } & (DirectoryEntryKind | NonDirectoryEntryKind);

export type DirectoryStatus = {
    readonly exists: false;
} | {
    readonly exists: true;
    readonly isDirectory: boolean;
};

export type FileManager = {
    checkReadability: (fileOrFolderPath: string) => Promise<FileOrFolderReadability>;
    checkDirectory: (fileOrFolderPath: string) => Promise<DirectoryStatus>;
    isExecutable: (filePath: string) => Promise<boolean>;
    readFile: (filePath: string) => Promise<string>;
    readFileBytes: (filePath: string) => Promise<Buffer>;
    writeFile: (filePath: string, content: string) => Promise<void>;
    removeFile: (filePath: string) => Promise<void>;
    writeBinaryFile: (filePath: string, content: Buffer) => Promise<void>;
    setExecutable: (filePath: string, executable: boolean) => Promise<void>;
    copyFile: (from: string, to: string) => Promise<void>;
    copyFileBytes: (from: string, to: string) => Promise<void>;
    copyDirectory: (from: string, to: string) => Promise<void>;
    listDirectoryEntries: (directoryPath: string) => Promise<readonly DirectoryEntry[]>;
    getRealPath: (filePath: string) => Promise<string>;
};

export function reuseFileRead<Value>(read: (filePath: string) => Promise<Value>): (filePath: string) => Promise<Value> {
    const reads = new Map<string, Promise<Value>>();
    return async function (filePath) {
        const result = reads.get(filePath) ?? read(filePath);
        reads.set(filePath, result);
        return result;
    };
}
