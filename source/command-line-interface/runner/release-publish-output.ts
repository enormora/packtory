import type { FileManager } from '../../file-manager/file-manager.ts';
import type { ReleasePullRequestGitHubClient } from './release-pull-request-github-client.ts';
import type { ReleasePullRequestPolicyConfiguration } from './release-pull-request-policy.ts';
import {
    authorizeReleasePublishFromCommit,
    authorizeReleasePublishFromPullRequest,
    type ReleasePublishAuthorization
} from './release-publish-authorization.ts';

type ReleasePublishOutputDependencies = {
    readonly fileManager: Pick<FileManager, 'readFile' | 'writeFile'>;
    readonly log: (message: string) => void;
    readonly readEnvironmentVariable: (name: string) => string | undefined;
    readonly readRequiredEnvironmentVariable: (name: string) => string;
};

type ReleasePublishRequest = {
    readonly configuration: ReleasePullRequestPolicyConfiguration;
    readonly client: Pick<ReleasePullRequestGitHubClient, 'getPullRequest' | 'listCommitPullRequests'>;
    readonly repository: string;
    readonly releasePullRequestNumber: string | undefined;
};

function formatAuthorizationOutput(authorization: ReleasePublishAuthorization): readonly string[] {
    if (!authorization.shouldPublish) {
        return [ 'should_publish=false' ];
    }
    return [
        'should_publish=true',
        `publish_commit_sha=${authorization.publishCommitHash}`,
        `release_commit_sha=${authorization.releaseCommitHash}`,
        `release_pull_request_number=${authorization.releasePullRequestNumber}`
    ];
}

async function readExistingOutput(
    dependencies: ReleasePublishOutputDependencies,
    githubOutputPath: string
): Promise<string> {
    try {
        return await dependencies.fileManager.readFile(githubOutputPath);
    } catch {
        return '';
    }
}

async function writeAuthorizationOutput(
    dependencies: ReleasePublishOutputDependencies,
    authorization: ReleasePublishAuthorization
): Promise<void> {
    const output = `${formatAuthorizationOutput(authorization).join('\n')}\n`;
    const githubOutputPath = dependencies.readEnvironmentVariable('GITHUB_OUTPUT');
    if (githubOutputPath === undefined) {
        dependencies.log(output.trimEnd());
        return;
    }
    await dependencies.fileManager.writeFile(
        githubOutputPath,
        `${await readExistingOutput(dependencies, githubOutputPath)}${output}`
    );
}

async function authorizePublish(
    dependencies: ReleasePublishOutputDependencies,
    request: ReleasePublishRequest
): Promise<ReleasePublishAuthorization> {
    const { client, configuration, releasePullRequestNumber, repository } = request;
    if (releasePullRequestNumber === undefined) {
        const commitHash = dependencies.readRequiredEnvironmentVariable('GITHUB_SHA');
        return authorizeReleasePublishFromCommit({
            commitHash,
            configuration,
            pullRequests: await client.listCommitPullRequests(commitHash),
            repository
        });
    }
    const referenceName = dependencies.readRequiredEnvironmentVariable('GITHUB_REF_NAME');
    if (referenceName !== configuration.defaultBranch) {
        throw new Error(`Manual release publish retries must run from ${configuration.defaultBranch}`);
    }
    return authorizeReleasePublishFromPullRequest({
        configuration,
        pullRequest: await client.getPullRequest(Number(releasePullRequestNumber)),
        repository
    });
}

export async function writeReleasePublishAuthorization(
    dependencies: ReleasePublishOutputDependencies,
    request: ReleasePublishRequest
): Promise<void> {
    await writeAuthorizationOutput(dependencies, await authorizePublish(dependencies, request));
}
