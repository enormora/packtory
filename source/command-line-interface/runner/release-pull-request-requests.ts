import { toGitHubRequest } from '../../common/github-request.ts';
import type { GitHubCommit, GitHubProvider, GitHubPullRequest } from './github-provider.ts';
import type { ReleasePullRequestCommitClientDependencies } from './release-pull-request-branch-commit.ts';

export type RequestContext = {
    readonly headers: Readonly<Record<string, string>>;
    readonly owner: string;
    readonly repository: string;
};

type GitHubResponse<Data> = Promise<{ readonly data: Data; }>;
type NumberedPullRequest = { readonly number: number; };
type OpenPullRequestsFilter = { readonly base: string; readonly head: string; };
type PullRequestText = { readonly body: string; readonly title: string; };
type AuthoredPullRequest = GitHubPullRequest & { readonly user: { readonly login: string; }; };
type CommitStatus = {
    readonly context: string;
    readonly description: string;
    readonly sha: string;
    readonly state: 'error' | 'failure' | 'pending' | 'success';
    readonly target_url: string | null;
};

export type ReleasePullRequestRequests = {
    readonly closePullRequest: (pullRequestNumber: number) => Promise<unknown>;
    readonly createCommitStatus: (status: CommitStatus) => Promise<unknown>;
    readonly createPullRequest: (
        input: OpenPullRequestsFilter & PullRequestText
    ) => GitHubResponse<NumberedPullRequest>;
    readonly deleteReference: (reference: string) => Promise<unknown>;
    readonly getBranch: (branch: string) => GitHubResponse<{ readonly commit: { readonly sha: string; }; }>;
    readonly getCommit: (reference: string) => GitHubResponse<GitHubCommit>;
    readonly getPullRequest: (pullRequestNumber: number) => GitHubResponse<AuthoredPullRequest>;
    readonly git: ReleasePullRequestCommitClientDependencies['git'];
    readonly graphql: ReleasePullRequestCommitClientDependencies['graphql'];
    readonly listCommitPullRequests: (commitHash: string) => Promise<readonly GitHubPullRequest[]>;
    readonly listOpenPullRequests: (filter: OpenPullRequestsFilter) => GitHubResponse<readonly NumberedPullRequest[]>;
    readonly listPullRequestFiles: (pullRequestNumber: number) => Promise<readonly { readonly filename: string; }[]>;
    readonly replaceLabels: (pullRequestNumber: number, labels: readonly string[]) => Promise<unknown>;
    readonly updatePullRequest: (
        pullRequestNumber: number,
        text: PullRequestText
    ) => GitHubResponse<NumberedPullRequest>;
};

export function createReleasePullRequestRequests(
    octokit: GitHubProvider,
    requestContext: RequestContext
): ReleasePullRequestRequests {
    const repositoryRequest = toGitHubRequest(requestContext);

    return {
        async closePullRequest(pullRequestNumber) {
            return octokit.request('PATCH /repos/{owner}/{repo}/pulls/{pull_number}', {
                ...repositoryRequest,
                pull_number: pullRequestNumber,
                state: 'closed'
            });
        },

        async createCommitStatus(status) {
            return octokit.request('POST /repos/{owner}/{repo}/statuses/{sha}', { ...repositoryRequest, ...status });
        },

        async createPullRequest(input) {
            return octokit.request('POST /repos/{owner}/{repo}/pulls', { ...repositoryRequest, ...input });
        },

        async deleteReference(reference) {
            return octokit.request('DELETE /repos/{owner}/{repo}/git/refs/{ref}', {
                ...repositoryRequest,
                ref: reference
            });
        },

        async getBranch(branch) {
            return octokit.request('GET /repos/{owner}/{repo}/branches/{branch}', { ...repositoryRequest, branch });
        },

        async getCommit(reference) {
            return octokit.request('GET /repos/{owner}/{repo}/commits/{ref}', {
                ...repositoryRequest,
                ref: reference
            });
        },

        async getPullRequest(pullRequestNumber) {
            return octokit.request('GET /repos/{owner}/{repo}/pulls/{pull_number}', {
                ...repositoryRequest,
                pull_number: pullRequestNumber
            });
        },

        git: {
            async createReference(input) {
                return octokit.request('POST /repos/{owner}/{repo}/git/refs', toGitHubRequest(input));
            },
            async deleteReference(input) {
                return octokit.request('DELETE /repos/{owner}/{repo}/git/refs/{ref}', toGitHubRequest(input));
            },
            async getReference(input) {
                return octokit.request('GET /repos/{owner}/{repo}/git/ref/{ref}', toGitHubRequest(input));
            },
            async updateReference(input) {
                return octokit.request('PATCH /repos/{owner}/{repo}/git/refs/{ref}', toGitHubRequest(input));
            }
        },

        async graphql(query, parameters) {
            return octokit.graphql(query, toGitHubRequest(parameters));
        },

        async listCommitPullRequests(commitHash) {
            return octokit.paginate('GET /repos/{owner}/{repo}/commits/{commit_sha}/pulls', {
                ...repositoryRequest,
                commit_sha: commitHash,
                per_page: 100
            });
        },

        async listOpenPullRequests(filter) {
            return octokit.request('GET /repos/{owner}/{repo}/pulls', {
                ...repositoryRequest,
                ...filter,
                state: 'open'
            });
        },

        async listPullRequestFiles(pullRequestNumber) {
            return octokit.paginate('GET /repos/{owner}/{repo}/pulls/{pull_number}/files', {
                ...repositoryRequest,
                pull_number: pullRequestNumber,
                per_page: 100
            });
        },

        async replaceLabels(pullRequestNumber, labels) {
            return octokit.request('PUT /repos/{owner}/{repo}/issues/{issue_number}/labels', {
                ...repositoryRequest,
                issue_number: pullRequestNumber,
                labels: Array.from(labels)
            });
        },

        async updatePullRequest(pullRequestNumber, text) {
            return octokit.request('PATCH /repos/{owner}/{repo}/pulls/{pull_number}', {
                ...repositoryRequest,
                pull_number: pullRequestNumber,
                ...text
            });
        }
    };
}
