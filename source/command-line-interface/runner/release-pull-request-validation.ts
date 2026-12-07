import type { ReleasePullRequestGitHubClient } from './release-pull-request-github-client.ts';
import {
    validateReleaseMergeGroupPolicy,
    validateReleasePullRequestPolicy,
    type ReleasePullRequestPolicyConfiguration,
    type ReleasePullRequestPolicyInput
} from './release-pull-request-policy.ts';

type GitHubMergeGroupEvent = {
    readonly base_sha?: string | undefined;
    readonly head_sha?: string | undefined;
};
type GitHubPullRequestEvent = {
    readonly number?: number | undefined;
};
type GitHubEvent = {
    readonly merge_group?: GitHubMergeGroupEvent | undefined;
    readonly pull_request?: GitHubPullRequestEvent | undefined;
};

function isGitHubEvent(value: unknown): value is GitHubEvent {
    return typeof value === 'object' && value !== null;
}

async function toPolicyInput(
    client: ReleasePullRequestGitHubClient,
    expectedBaseHash: string,
    pullRequestNumber: number
): Promise<ReleasePullRequestPolicyInput> {
    const pullRequest = await client.getPullRequestHead(pullRequestNumber);
    return {
        author: pullRequest.author,
        changedFiles: pullRequest.changedFiles,
        expectedBaseHash,
        headReference: pullRequest.headReference,
        labels: pullRequest.labels,
        parentHashes: pullRequest.parentHashes,
        subject: pullRequest.subject,
        title: pullRequest.title
    };
}

async function runPullRequestValidation(
    client: ReleasePullRequestGitHubClient,
    configuration: ReleasePullRequestPolicyConfiguration,
    event: GitHubEvent
): Promise<void> {
    const pullRequestNumber = event.pull_request?.number;
    if (pullRequestNumber === undefined) {
        throw new Error('GitHub pull_request event payload is missing pull_request.number');
    }
    const expectedBaseHash = await client.getBranchHeadHash(configuration.defaultBranch);
    const policyInput = await toPolicyInput(client, expectedBaseHash, pullRequestNumber);
    if (policyInput.labels.includes(configuration.label)) {
        validateReleasePullRequestPolicy(policyInput, configuration);
    }
}

async function runMergeGroupValidation(
    client: ReleasePullRequestGitHubClient,
    configuration: ReleasePullRequestPolicyConfiguration,
    event: GitHubEvent
): Promise<void> {
    const headHash = event.merge_group?.head_sha;
    const expectedBaseHash = event.merge_group?.base_sha;
    if (headHash === undefined || expectedBaseHash === undefined) {
        throw new Error('GitHub merge_group event payload is missing merge group SHAs');
    }
    const pullRequests = await client.listCommitPullRequests(headHash);
    const policyInputs = await Promise.all(
        pullRequests.map(async function (pullRequest) {
            return toPolicyInput(client, expectedBaseHash, pullRequest.number);
        })
    );
    validateReleaseMergeGroupPolicy({ pullRequests: policyInputs }, configuration);
}

export async function validateReleasePullRequestEvent(
    client: ReleasePullRequestGitHubClient,
    configuration: ReleasePullRequestPolicyConfiguration,
    eventName: string,
    eventJson: string
): Promise<void> {
    const event: unknown = JSON.parse(eventJson);
    if (!isGitHubEvent(event)) {
        throw new Error('GitHub event payload must be an object');
    }
    if (eventName === 'pull_request') {
        await runPullRequestValidation(client, configuration, event);
        return;
    }
    if (eventName === 'merge_group') {
        await runMergeGroupValidation(client, configuration, event);
        return;
    }
    throw new Error('release-pull-request validate only supports pull_request and merge_group events');
}
