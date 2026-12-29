import fileSystem from 'node:fs';
import path from 'node:path';
import type {
    DirectoryEntry,
    DirectoryStatus,
    FileManager as FileManagerContract,
    FileOrFolderReadability
} from './file-manager.ts';
import { isExecutableFileMode } from './permissions.ts';

export type FileManager = FileManagerContract;

export type FileManagerDependencies = {
    readonly hostFileSystem: typeof fileSystem.promises;
};

const executableFileMode = 0o755;
const regularFileMode = 0o644;

function describeDirectoryEntry(name: string, isDirectory: boolean, isSymbolicLink: boolean): DirectoryEntry {
    return isDirectory
        ? { name, isDirectory: true, isSymbolicLink: false }
        : { name, isDirectory: false, isSymbolicLink };
}

async function checkDirectoryStatus(
    hostFileSystem: Readonly<FileManagerDependencies['hostFileSystem']>,
    fileOrFolderPath: string
): Promise<DirectoryStatus> {
    try {
        const fileStatus = await hostFileSystem.stat(fileOrFolderPath);
        return { exists: true, isDirectory: fileStatus.isDirectory() };
    } catch {
        return { exists: false };
    }
}

function createFolderPreparation(
    checkReadability: FileManager['checkReadability'],
    hostFileSystem: Pick<FileManagerDependencies['hostFileSystem'], 'mkdir'>
): (filePath: string) => Promise<void> {
    const pendingFolderPreparation = new Map<string, Promise<void>>();
    async function ensureFolderExists(folderPath: string): Promise<void> {
        const readability = await checkReadability(folderPath);
        if (!readability.isReadable) {
            await hostFileSystem.mkdir(folderPath, { recursive: true });
        }
    }

    async function prepareFolder(folderPath: string): Promise<void> {
        try {
            await ensureFolderExists(folderPath);
        } finally {
            pendingFolderPreparation.delete(folderPath);
        }
    }

    return async function ensureContainingFolder(filePath) {
        const folderPath = path.dirname(filePath);
        const preparation = pendingFolderPreparation.get(folderPath) ?? prepareFolder(folderPath);
        pendingFolderPreparation.set(folderPath, preparation);
        await preparation;
    };
}

export function createFileManager(dependencies: FileManagerDependencies): FileManager {
    const { hostFileSystem } = dependencies;

    async function checkReadability(fileOrFolderPath: string): Promise<FileOrFolderReadability> {
        try {
            await hostFileSystem.access(fileOrFolderPath, fileSystem.constants.R_OK);
            return { isReadable: true };
        } catch {
            return { isReadable: false };
        }
    }

    const ensureContainingFolder = createFolderPreparation(checkReadability, hostFileSystem);

    async function writeFile(filePath: string, content: string): Promise<void> {
        await ensureContainingFolder(filePath);
        await hostFileSystem.writeFile(filePath, content, { encoding: 'utf8' });
    }

    async function writeBinaryFile(filePath: string, content: Buffer): Promise<void> {
        await ensureContainingFolder(filePath);
        await hostFileSystem.writeFile(filePath, content);
    }

    async function readFile(filePath: string): Promise<string> {
        return hostFileSystem.readFile(filePath, { encoding: 'utf8' });
    }

    async function readFileBytes(filePath: string): Promise<Buffer> {
        return hostFileSystem.readFile(filePath);
    }

    async function getFileMode(filePath: string): Promise<number> {
        const fileStatus = await hostFileSystem.stat(filePath);
        return fileStatus.mode;
    }

    async function setExecutable(filePath: string, executable: boolean): Promise<void> {
        const mode = executable ? executableFileMode : regularFileMode;
        await hostFileSystem.chmod(filePath, mode);
    }

    return {
        checkReadability,

        async checkDirectory(fileOrFolderPath) {
            return checkDirectoryStatus(hostFileSystem, fileOrFolderPath);
        },

        writeFile,

        async removeFile(filePath) {
            await hostFileSystem.rm(filePath, { force: true });
        },

        writeBinaryFile,

        setExecutable,

        readFile,

        async isExecutable(filePath) {
            return isExecutableFileMode(await getFileMode(filePath));
        },

        readFileBytes,

        async copyFile(from, to) {
            const content = await readFile(from);
            await writeFile(to, content);
        },

        async copyFileBytes(from, to) {
            await ensureContainingFolder(to);
            await hostFileSystem.copyFile(from, to);
        },

        async copyDirectory(from, to) {
            await hostFileSystem.cp(from, to, {
                mode: fileSystem.constants.COPYFILE_FICLONE,
                preserveTimestamps: true,
                recursive: true,
                verbatimSymlinks: true
            });
        },

        async listDirectoryEntries(directoryPath) {
            const entries = await hostFileSystem.readdir(directoryPath, { withFileTypes: true });
            return entries.map(function (entry) {
                return describeDirectoryEntry(entry.name, entry.isDirectory(), entry.isSymbolicLink());
            });
        },

        async getRealPath(filePath) {
            return hostFileSystem.realpath(filePath);
        }
    };
}
