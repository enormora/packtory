import { Octokit } from '@octokit/core';
import { paginateRest } from '@octokit/plugin-paginate-rest';
import type { PaginatedGitHubEndpoints } from '../common/github-request.ts';
import type { GitHubRepositoryContext } from './runner-configuration.ts';

type WorkflowRunsResponse = {
    readonly workflow_runs: readonly WorkflowRunResponse[];
};

export type WorkflowRunResponse = {
    readonly conclusion: string | null;
    readonly event: string;
    readonly head_sha: string;
    readonly html_url: string;
    readonly status: string | null;
    readonly updated_at: string;
};

export type PullRequestResponse = {
    readonly created_at: string;
    readonly html_url: string;
    readonly number: number;
};

type BranchResponse = {
    readonly commit: {
        readonly sha: string;
    };
};

export type TimelineEventResponse = {
    readonly created_at?: string | null | undefined;
    readonly committer?: { readonly date: string; } | undefined;
    readonly event?: string | undefined;
};

type WorkflowResponse = {
    readonly path: string;
    readonly state: string;
};

export type GitHubRepositoryClient = {
    readonly getDefaultBranch: () => Promise<BranchResponse>;
    readonly getWorkflow: (workflowFile: string) => Promise<WorkflowResponse>;
    readonly listDefaultBranchPushRuns: (
        workflowFile: string,
        headHash: string
    ) => Promise<readonly WorkflowRunResponse[]>;
    readonly listOpenPullRequests: () => Promise<readonly PullRequestResponse[]>;
    readonly listTimelineEvents: (pullRequestNumber: number) => Promise<readonly TimelineEventResponse[]>;
};

function readReflectedProperty(value: unknown, property: string): unknown {
    return Reflect.get(new Object(value), property) as unknown;
}

function createGitHubRequestError(error: unknown): Error {
    const requestAddress = String(readReflectedProperty(readReflectedProperty(error, 'request'), 'url'));
    const status = String(readReflectedProperty(error, 'status'));
    const parsedAddress = new URL(requestAddress);
    return new Error(`GitHub API request failed (${status}) for ${parsedAddress.pathname}${parsedAddress.search}`, {
        cause: error
    });
}

async function resolveGitHubResponse<T>(request: Promise<T>): Promise<T> {
    try {
        return await request;
    } catch (error) {
        throw createGitHubRequestError(error);
    }
}

type RepositoryRequestContext = {
    readonly headers: Readonly<Record<string, string>>;
    readonly owner: string;
    readonly repo: string;
};

function createRequestHeaders(context: GitHubRepositoryContext): Readonly<Record<string, string>> {
    return {
        accept: 'application/vnd.github+json',
        authorization: `Bearer ${context.token}`,
        'user-agent': 'packtory-github-release-gate',
        'x-github-api-version': '2022-11-28'
    };
}

export function createGitHubRepositoryClient(
    fetchImplementation: typeof globalThis.fetch,
    context: GitHubRepositoryContext
): GitHubRepositoryClient {
    const GitHubWebClient = Octokit.plugin(paginateRest);
    const requestContext: RepositoryRequestContext = {
        headers: createRequestHeaders(context),
        owner: context.owner,
        repo: context.repository
    };
    const octokit: PaginatedGitHubEndpoints = new GitHubWebClient({
        baseUrl: context.applicationProgrammingInterfaceBaseAddress,
        request: {
            fetch: fetchImplementation,
            headers: requestContext.headers
        }
    });

    return {
        async getDefaultBranch() {
            const response = await resolveGitHubResponse<{ readonly data: BranchResponse; }>(
                octokit.request('GET /repos/{owner}/{repo}/branches/{branch}', {
                    ...requestContext,
                    branch: context.defaultBranch
                })
            );
            return response.data;
        },

        async getWorkflow(workflowFile) {
            const response = await resolveGitHubResponse<{ readonly data: WorkflowResponse; }>(
                octokit.request('GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}', {
                    ...requestContext,
                    workflow_id: workflowFile
                })
            );
            return response.data;
        },

        async listDefaultBranchPushRuns(workflowFile, headHash) {
            const response = await resolveGitHubResponse<{ readonly data: WorkflowRunsResponse; }>(
                octokit.request('GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs', {
                    ...requestContext,
                    workflow_id: workflowFile,
                    branch: context.defaultBranch,
                    event: 'push',
                    head_sha: headHash,
                    per_page: 100
                })
            );
            return response.data.workflow_runs;
        },

        async listOpenPullRequests() {
            return resolveGitHubResponse<readonly PullRequestResponse[]>(
                octokit.paginate('GET /repos/{owner}/{repo}/pulls', {
                    ...requestContext,
                    state: 'open',
                    base: context.defaultBranch,
                    per_page: 100
                })
            );
        },

        async listTimelineEvents(pullRequestNumber) {
            return resolveGitHubResponse<readonly TimelineEventResponse[]>(
                octokit.paginate('GET /repos/{owner}/{repo}/issues/{issue_number}/timeline', {
                    ...requestContext,
                    issue_number: pullRequestNumber,
                    per_page: 100
                })
            );
        }
    };
}
