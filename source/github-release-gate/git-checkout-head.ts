import path from 'node:path';
import type { FileManager } from '../file-manager/file-manager.ts';
import type { CurrentGitHeadReader } from '../git/current-git-head.ts';

type GitExecutableFiles = Pick<FileManager, 'checkDirectory' | 'checkReadability' | 'isExecutable'>;
type Platform = typeof process.platform;

type GitOutputReader = (gitExecutable: string, commandArguments: readonly string[]) => Promise<string>;

export type GitCheckoutHeadReaderDependencies = {
    readonly fileManager: GitExecutableFiles;
    readonly readGitOutput: GitOutputReader;
    readonly repositoryFolder: string;
    readonly platform: Platform;
    readonly executableSearchPath: string;
};

async function isGitExecutable(
    fileManager: GitExecutableFiles,
    platform: Platform,
    executable: string
): Promise<boolean> {
    const status = await fileManager.checkDirectory(executable);
    if (!status.exists || status.isDirectory) {
        return false;
    }
    if (platform !== 'win32') {
        return await fileManager.isExecutable(executable);
    }
    const { isReadable } = await fileManager.checkReadability(executable);
    return isReadable;
}

async function findGitExecutable(
    fileManager: GitExecutableFiles,
    platform: Platform,
    executableSearchPath: string
): Promise<string | undefined> {
    const executableName = platform === 'win32' ? 'git.exe' : 'git';
    const directories = executableSearchPath.split(path.delimiter).filter(path.isAbsolute);
    for (const directory of directories) {
        const executable = path.join(directory, executableName);
        if (await isGitExecutable(fileManager, platform, executable)) {
            return executable;
        }
    }
    return undefined;
}

async function readHeadOutput(
    readGitOutput: GitOutputReader,
    gitExecutable: string,
    repositoryFolder: string
): Promise<string> {
    try {
        const headArguments = [ '-C', repositoryFolder, 'rev-parse', '--verify', 'HEAD' ];
        const output = await readGitOutput(gitExecutable, headArguments);
        return output.trim();
    } catch {
        return '';
    }
}

export function createGitCheckoutHeadReader(dependencies: GitCheckoutHeadReaderDependencies): CurrentGitHeadReader {
    const { fileManager, readGitOutput, repositoryFolder, platform, executableSearchPath } = dependencies;
    return async function () {
        const gitExecutable = await findGitExecutable(fileManager, platform, executableSearchPath);
        if (gitExecutable === undefined) {
            return undefined;
        }
        const head = await readHeadOutput(readGitOutput, gitExecutable, repositoryFolder);
        return head === '' ? undefined : head;
    };
}
