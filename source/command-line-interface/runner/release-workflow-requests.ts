import { toGitHubRequest } from '../../common/github-request.ts';
import type { GitHubProvider } from './github-provider.ts';
import type { RequestContext } from './release-pull-request-requests.ts';
import type {
    CancelActiveDispatchedWorkflowRunsInput,
    DeleteActionRequiredPullRequestRunsInput,
    WorkflowRunsResponse
} from './release-pull-request-workflow-run-cancellation.ts';

type GitHubResponse<Data> = Promise<{ readonly data: Data; }>;
type WorkflowResponse = { readonly id: number; readonly name: string; readonly path: string; };
type WorkflowRunResultResponse = { readonly conclusion: string | null; readonly html_url: string; };
type WorkflowJobResponse = {
    readonly conclusion: string | null;
    readonly html_url?: string | null | undefined;
    readonly name: string;
};

type ReleaseWorkflowRequests =
    Pick<CancelActiveDispatchedWorkflowRunsInput, 'cancelWorkflowRun' | 'listWorkflowRuns'> &
    Pick<DeleteActionRequiredPullRequestRunsInput, 'deleteWorkflowRun' | 'listWorkflowRunsForRepository'> &
    {
        readonly dispatchWorkflow: (workflowIdentifier: number, reference: string) => Promise<unknown>;
        readonly getWorkflowRun: (runIdentifier: number) => GitHubResponse<WorkflowRunResultResponse>;
        readonly listDispatchedRuns: (branch: string) => Promise<WorkflowRunsResponse>;
        readonly listDispatchedWorkflowRuns: (
            branch: string,
            workflowIdentifier: number
        ) => Promise<WorkflowRunsResponse>;
        readonly listWorkflowRunJobs: (
            runIdentifier: number
        ) => GitHubResponse<{ readonly jobs: readonly WorkflowJobResponse[]; }>;
        readonly listWorkflows: () => GitHubResponse<{ readonly workflows: readonly WorkflowResponse[]; }>;
    };

export function createReleaseWorkflowRequests(
    octokit: GitHubProvider,
    requestContext: RequestContext
): ReleaseWorkflowRequests {
    const repositoryRequest = toGitHubRequest(requestContext);

    return {
        async cancelWorkflowRun(request) {
            return octokit.request(
                'POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel',
                toGitHubRequest(request)
            );
        },

        async deleteWorkflowRun(request) {
            return octokit.request('DELETE /repos/{owner}/{repo}/actions/runs/{run_id}', toGitHubRequest(request));
        },

        async dispatchWorkflow(workflowIdentifier, reference) {
            return octokit.request('POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches', {
                ...repositoryRequest,
                ref: reference,
                workflow_id: workflowIdentifier
            });
        },

        async getWorkflowRun(runIdentifier) {
            return octokit.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}', {
                ...repositoryRequest,
                run_id: runIdentifier
            });
        },

        async listDispatchedRuns(branch) {
            return octokit.request('GET /repos/{owner}/{repo}/actions/runs', {
                ...repositoryRequest,
                branch,
                event: 'workflow_dispatch',
                per_page: 100
            });
        },

        async listDispatchedWorkflowRuns(branch, workflowIdentifier) {
            return octokit.request('GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs', {
                ...repositoryRequest,
                branch,
                event: 'workflow_dispatch',
                workflow_id: workflowIdentifier,
                per_page: 100
            });
        },

        async listWorkflowRunJobs(runIdentifier) {
            return octokit.request('GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs', {
                ...repositoryRequest,
                run_id: runIdentifier,
                per_page: 100
            });
        },

        async listWorkflowRuns(request) {
            return octokit.request(
                'GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs',
                toGitHubRequest(request)
            );
        },

        async listWorkflowRunsForRepository(request) {
            return octokit.request('GET /repos/{owner}/{repo}/actions/runs', toGitHubRequest(request));
        },

        async listWorkflows() {
            return octokit.request('GET /repos/{owner}/{repo}/actions/workflows', {
                ...repositoryRequest,
                per_page: 100
            });
        }
    };
}
