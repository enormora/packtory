import { execFile as executeFile } from 'node:child_process';
import path from 'node:path';
import type { FileManager } from '../../file-manager/file-manager.ts';
import type { CurrentGitHeadReader } from '../../git/current-git-head.ts';

type GitExecutableFiles = Pick<FileManager, 'checkDirectory' | 'checkReadability' | 'isExecutable'>;
type Platform = typeof process.platform;

const gitCommandTimeoutMilliseconds = 5000;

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

async function readGitCheckoutHead(gitExecutable: string, repositoryFolder: string): Promise<string | undefined> {
    return await new Promise(function (resolve) {
        executeFile(gitExecutable, [ 'rev-parse', '--verify', 'HEAD' ], {
            cwd: repositoryFolder,
            encoding: 'utf8',
            timeout: gitCommandTimeoutMilliseconds
        }, function (error, standardOutput) {
            const head = standardOutput.trim();
            resolve(error === null && head.length > 0 ? head : undefined);
        });
    });
}

export function composeGitCheckoutHeadReader(
    fileManager: GitExecutableFiles,
    repositoryFolder: string,
    platform: Platform,
    executableSearchPath: string
): CurrentGitHeadReader {
    return async function () {
        const gitExecutable = await findGitExecutable(fileManager, platform, executableSearchPath);
        return gitExecutable === undefined ? undefined : await readGitCheckoutHead(gitExecutable, repositoryFolder);
    };
}
