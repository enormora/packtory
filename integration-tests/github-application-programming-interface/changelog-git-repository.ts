import { execFile as executeFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import operatingSystem from 'node:os';
import path from 'node:path';

const gitExecutable = '/usr/bin/env';

async function git(workingDirectory: string, commandArguments: readonly string[]): Promise<void> {
    await new Promise<void>(function (resolve, reject) {
        executeFile(gitExecutable, [ 'git', ...commandArguments ], {
            cwd: workingDirectory,
            timeout: 5000
        }, function (error) {
            if (error === null) {
                resolve();
                return;
            }
            reject(error instanceof Error ? error : new Error('Git command failed', { cause: error }));
        });
    });
}

async function configureRepository(repositoryPath: string): Promise<void> {
    await git(repositoryPath, [ 'init', '--initial-branch=main' ]);
    await git(repositoryPath, [ 'config', 'user.name', 'Packtory Test' ]);
    await git(repositoryPath, [ 'config', 'user.email', 'packtory@example.test' ]);
    await git(repositoryPath, [ 'config', 'commit.gpgSign', 'false' ]);
}

async function commitBase(repositoryPath: string): Promise<void> {
    await writeFile(path.join(repositoryPath, 'README.md'), 'base\n');
    await git(repositoryPath, [ 'add', 'README.md' ]);
    await git(repositoryPath, [ 'commit', '-m', 'Initial commit' ]);
    await git(repositoryPath, [ '-c', 'tag.gpgSign=false', 'tag', '--no-sign', 'package-a@1.0.0', 'HEAD' ]);
}

async function commitMergedPullRequest(
    repositoryPath: string,
    pullRequestNumber: number,
    branchName: string,
    title: string
): Promise<void> {
    await git(repositoryPath, [
        'commit',
        '--allow-empty',
        '-m',
        `Merge pull request #${pullRequestNumber} from owner/${branchName}`,
        '-m',
        title
    ]);
}

async function commitMergedPullRequests(repositoryPath: string): Promise<void> {
    const pullRequests = [
        [ 1, 'update-react', 'Update React to v19' ],
        [ 2, 'move-readme', 'Move package README into source/packages' ],
        [ 3, 'update-readme', 'Update package README content' ],
        [ 4, 'update-old-rule', 'Update old rule behavior' ],
        [ 5, 'rename-old-rule', 'Rename old rule' ],
        [ 6, 'fix-subsumed-rule', 'Fix subsumed rule behavior' ],
        [ 7, 'subsume-old-rule', 'Subsume old rule into new rule' ],
        [ 8, 'remove-legacy-rules', 'Remove legacy rules' ]
    ] as const;

    for (const [ pullRequestNumber, branchName, title ] of pullRequests) {
        await commitMergedPullRequest(repositoryPath, pullRequestNumber, branchName, title);
    }
}

export async function createChangelogGitRepository(): Promise<string> {
    const repositoryPath = await mkdtemp(path.join(operatingSystem.tmpdir(), 'packtory-pr-log-'));
    await configureRepository(repositoryPath);
    await commitBase(repositoryPath);
    await commitMergedPullRequests(repositoryPath);
    return repositoryPath;
}
