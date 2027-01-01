import pMap from 'p-map';
import { packageManifestFilePath } from '../common/package-layout.ts';
import type { GitCommandRunner } from '../git/git-command.ts';
import { changedPackageManifestFields } from './package-manifest-fields.ts';

export type PullRequestManifestFields = ReadonlyMap<number, readonly string[]>;
export type PullRequestManifestFieldsReader = (baseReference: string) => Promise<PullRequestManifestFields>;

type PullRequestManifestFieldsReaderDependencies = {
    readonly runGitCommand: GitCommandRunner;
    readonly repositoryFolder: string;
};
type PullRequestCommit = {
    readonly identifier: number;
    readonly revision: string;
};
type PullRequestCommitFields = readonly [identifier: number, fields: readonly string[]];

const maximumConcurrentCommitReads = 4;

function parsePullRequestCommit(line: string): readonly PullRequestCommit[] {
    const groups =
        /^(?<revision>\S+) (?:(?:Revert ")?Merge pull request #(?<merged>\d+) from .*|.+ \(#(?<squashed>\d+)\))$/u
            .exec(line)
            ?.groups;
    if (groups?.revision === undefined) {
        return [];
    }
    return [ { identifier: Number(groups.merged ?? groups.squashed), revision: groups.revision } ];
}

function combineFieldsByPullRequest(commits: readonly PullRequestCommitFields[]): PullRequestManifestFields {
    const fieldsByPullRequest = new Map<number, readonly string[]>();
    for (const [ identifier, fields ] of commits) {
        const combined = new Set([ ...fieldsByPullRequest.get(identifier) ?? [], ...fields ]);
        fieldsByPullRequest.set(identifier, Array.from(combined));
    }
    return fieldsByPullRequest;
}

export function createPullRequestManifestFieldsReader(
    dependencies: PullRequestManifestFieldsReaderDependencies
): PullRequestManifestFieldsReader {
    async function git(commandArguments: readonly string[]): Promise<string> {
        const { standardOutput } = await dependencies.runGitCommand(
            'git',
            [ '-C', dependencies.repositoryFolder, ...commandArguments ]
        );
        return standardOutput;
    }

    async function readManifestAt(revision: string): Promise<string> {
        return git([ 'show', `${revision}:${packageManifestFilePath}` ]);
    }

    async function readPullRequestCommits(baseReference: string): Promise<readonly PullRequestCommit[]> {
        const log = await git([
            'log',
            '--first-parent',
            '--no-patch',
            '--diff-filter=M',
            '--format=%H %s',
            `${baseReference}..HEAD`,
            '--',
            packageManifestFilePath
        ]);
        return log.split('\n').flatMap(parsePullRequestCommit);
    }

    async function readChangedFields(commit: PullRequestCommit): Promise<PullRequestCommitFields> {
        const [ previousManifest, currentManifest ] = await Promise.all([
            readManifestAt(`${commit.revision}^1`),
            readManifestAt(commit.revision)
        ]);
        return [ commit.identifier, changedPackageManifestFields(previousManifest, currentManifest) ];
    }

    return async function (baseReference) {
        const commits = await readPullRequestCommits(baseReference);
        return combineFieldsByPullRequest(
            await pMap(commits, readChangedFields, { concurrency: maximumConcurrentCommitReads })
        );
    };
}
