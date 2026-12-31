import {
    createGitHubJavaScriptObjectNotationRequestHeaders,
    isMissingGitHubReferenceError,
    resolveGitHubResponse,
    resolveGitHubResponseUnless
} from './github-application-programming-interface-request.ts';
import {
    createGitHubProvider,
    isMergedPullRequest,
    readCommitSubject,
    readLabelNames,
    type GitHubCommit,
    type GitHubPullRequest
} from './github-provider.ts';
import {
    createReleasePullRequestCommitClient,
    type CreateCommitOnBranchInput
} from './release-pull-request-branch-commit.ts';
import {
    createReleasePullRequestRequests,
    type ReleasePullRequestRequests,
    type RequestContext
} from './release-pull-request-requests.ts';
import {
    createReleasePullRequestWorkflowClient,
    type ReleasePullRequestWorkflowClient
} from './release-pull-request-workflow-client.ts';

export type PullRequestDetails = {
    readonly author: string;
    readonly baseReference: string;
    readonly changedFiles: readonly string[];
    readonly headReference: string;
    readonly headRepository: string;
    readonly labels: readonly string[];
    readonly mergeCommitHash: string | undefined;
    readonly merged: boolean;
    readonly number: number;
    readonly subject: string;
    readonly title: string;
};

type PullRequestHeadDetails = {
    readonly author: string;
    readonly changedFiles: readonly string[];
    readonly headReference: string;
    readonly labels: readonly string[];
    readonly parentHashes: readonly string[];
    readonly subject: string;
    readonly title: string;
};

type CloseOpenReleasePullRequestsInput = {
    readonly baseBranch: string;
    readonly releaseBranch: string;
};
type CreateOrUpdateReleasePullRequestInput = {
    readonly baseBranch: string;
    readonly body: string;
    readonly label: string;
    readonly releaseBranch: string;
    readonly title: string;
};
type CreateReleasePullRequestInput = {
    readonly baseBranch: string;
    readonly body: string;
    readonly releaseBranch: string;
    readonly title: string;
};
type CreateStatusInput = {
    readonly commitHash: string;
    readonly context: string;
    readonly description: string;
    readonly state: 'error' | 'failure' | 'pending' | 'success';
    readonly targetAddress: string | undefined;
};
type ReleasePullRequestUpdateInput = {
    readonly body: string;
    readonly title: string;
};
export type ReleasePullRequestGitHubClient = {
    readonly closeOpenReleasePullRequests: (input: CloseOpenReleasePullRequestsInput) => Promise<void>;
    readonly createCommitOnBranch: (input: CreateCommitOnBranchInput) => Promise<string>;
    readonly createOrUpdateReleasePullRequest: (input: CreateOrUpdateReleasePullRequestInput) => Promise<number>;
    readonly createStatus: (input: CreateStatusInput) => Promise<void>;
    readonly deleteBranch: (branch: string) => Promise<void>;
    readonly getBranchHeadHash: (branch: string) => Promise<string>;
    readonly getPullRequest: (pullRequestNumber: number) => Promise<PullRequestDetails>;
    readonly getPullRequestHead: (pullRequestNumber: number) => Promise<PullRequestHeadDetails>;
    readonly listCommitPullRequests: (commitHash: string) => Promise<readonly PullRequestDetails[]>;
} & ReleasePullRequestWorkflowClient;

type GitHubClientContext = {
    readonly applicationProgrammingInterfaceBaseAddress: string;
    readonly fetch: typeof globalThis.fetch;
    readonly owner: string;
    readonly repository: string;
    readonly token: string | undefined;
};

type PullRequestReader = {
    readonly readCommit: (commitHash: string) => Promise<GitHubCommit>;
    readonly readPullRequestFiles: (pullRequestNumber: number) => Promise<readonly string[]>;
    readonly toPullRequestDetails: (pullRequest: GitHubPullRequest) => Promise<PullRequestDetails>;
};

function createPullRequestReader(
    requests: Pick<ReleasePullRequestRequests, 'getCommit' | 'listPullRequestFiles'>
): PullRequestReader {
    async function readPullRequestFiles(pullRequestNumber: number): Promise<readonly string[]> {
        const files = await resolveGitHubResponse(requests.listPullRequestFiles(pullRequestNumber));
        return files.map(function (file) {
            return file.filename;
        });
    }

    async function readCommit(commitHash: string): Promise<GitHubCommit> {
        const response = await resolveGitHubResponse(requests.getCommit(commitHash));
        return response.data;
    }

    async function toPullRequestDetails(pullRequest: GitHubPullRequest): Promise<PullRequestDetails> {
        const commit = await readCommit(pullRequest.head.sha);
        return {
            author: pullRequest.user?.login ?? '',
            baseReference: pullRequest.base.ref,
            changedFiles: await readPullRequestFiles(pullRequest.number),
            headReference: pullRequest.head.ref,
            headRepository: pullRequest.head.repo?.full_name ?? '',
            labels: readLabelNames(pullRequest.labels),
            mergeCommitHash: pullRequest.merge_commit_sha ?? undefined,
            merged: isMergedPullRequest(pullRequest),
            number: pullRequest.number,
            subject: readCommitSubject(commit),
            title: pullRequest.title
        };
    }

    return { readCommit, readPullRequestFiles, toPullRequestDetails };
}

export function createReleasePullRequestGitHubClient(context: GitHubClientContext): ReleasePullRequestGitHubClient {
    const requestContext: RequestContext = {
        headers: createGitHubJavaScriptObjectNotationRequestHeaders(context.token, 'packtory-release-pull-request'),
        owner: context.owner,
        repository: context.repository
    };
    const octokit = createGitHubProvider({
        baseAddress: context.applicationProgrammingInterfaceBaseAddress,
        fetch: context.fetch,
        headers: requestContext.headers
    });
    const requests = createReleasePullRequestRequests(octokit, requestContext);
    const { readCommit, readPullRequestFiles, toPullRequestDetails } = createPullRequestReader(requests);
    const commitClient = createReleasePullRequestCommitClient({
        git: requests.git,
        graphql: requests.graphql,
        headers: requestContext.headers,
        owner: context.owner,
        repository: context.repository,
        repositoryNameWithOwner: `${context.owner}/${context.repository}`
    });

    async function createReleasePullRequest(input: CreateReleasePullRequestInput): Promise<number> {
        const response = await resolveGitHubResponse(
            requests.createPullRequest({
                base: input.baseBranch,
                body: input.body,
                head: input.releaseBranch,
                title: input.title
            })
        );
        return response.data.number;
    }

    async function updateReleasePullRequest(
        input: ReleasePullRequestUpdateInput,
        pullRequestNumber: number
    ): Promise<number> {
        const response = await resolveGitHubResponse(
            requests.updatePullRequest(pullRequestNumber, { body: input.body, title: input.title })
        );
        return response.data.number;
    }

    async function listOpenReleasePullRequests(
        input: CloseOpenReleasePullRequestsInput
    ): Promise<readonly { readonly number: number; }[]> {
        const response = await resolveGitHubResponse(
            requests.listOpenPullRequests({
                base: input.baseBranch,
                head: `${context.owner}:${input.releaseBranch}`
            })
        );
        return response.data;
    }

    return {
        async closeOpenReleasePullRequests(input) {
            const openPullRequests = await listOpenReleasePullRequests(input);
            for (const pullRequest of openPullRequests) {
                await resolveGitHubResponse(requests.closePullRequest(pullRequest.number));
            }
        },

        async createCommitOnBranch(input) {
            return commitClient.createCommitOnBranch(input);
        },

        async createOrUpdateReleasePullRequest(input) {
            const [ existingPullRequest ] = await listOpenReleasePullRequests(input);
            const pullRequestNumber = existingPullRequest === undefined
                ? await createReleasePullRequest(input)
                : await updateReleasePullRequest(input, existingPullRequest.number);

            await resolveGitHubResponse(requests.replaceLabels(pullRequestNumber, [ input.label ]));
            return pullRequestNumber;
        },

        async createStatus(input) {
            await resolveGitHubResponse(
                requests.createCommitStatus({
                    context: input.context,
                    description: input.description,
                    sha: input.commitHash,
                    state: input.state,
                    target_url: input.targetAddress ?? null
                })
            );
        },

        async deleteBranch(branch) {
            await resolveGitHubResponseUnless(
                requests.deleteReference(`heads/${branch}`),
                isMissingGitHubReferenceError
            );
        },

        async getBranchHeadHash(branch) {
            const response = await resolveGitHubResponse(requests.getBranch(branch));
            return response.data.commit.sha;
        },

        async getPullRequest(pullRequestNumber) {
            const response = await resolveGitHubResponse(requests.getPullRequest(pullRequestNumber));
            return toPullRequestDetails(response.data);
        },

        async getPullRequestHead(pullRequestNumber) {
            const response = await resolveGitHubResponse(requests.getPullRequest(pullRequestNumber));
            const pullRequest = response.data;
            const commit = await readCommit(pullRequest.head.sha);
            return {
                author: pullRequest.user.login,
                changedFiles: await readPullRequestFiles(pullRequest.number),
                headReference: pullRequest.head.ref,
                labels: readLabelNames(pullRequest.labels),
                parentHashes: commit.parents.map(function (parent) {
                    return parent.sha;
                }),
                subject: readCommitSubject(commit),
                title: pullRequest.title
            };
        },

        async listCommitPullRequests(commitHash) {
            const pullRequests = await resolveGitHubResponse(requests.listCommitPullRequests(commitHash));
            return Promise.all(pullRequests.map(toPullRequestDetails));
        },

        ...createReleasePullRequestWorkflowClient(octokit, requestContext)
    };
}
