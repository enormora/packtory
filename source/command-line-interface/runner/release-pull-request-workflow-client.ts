import { toGitHubRequest } from '../../common/github-request.ts';
import { resolveGitHubResponse } from './github-application-programming-interface-request.ts';
import type { GitHubProvider } from './github-provider.ts';
import {
    cancelActiveDispatchedWorkflowRuns,
    deleteActionRequiredPullRequestRuns
} from './release-pull-request-workflow-run-cancellation.ts';
import {
    findWorkflowRunIdentifierInRuns,
    observedWorkflowRunIdentifiers,
    selectReleaseWorkflow,
    workflowMatchesIdentifier,
    type ReleaseWorkflow,
    type ReleaseWorkflowRun,
    type WorkflowRunLookupResult
} from './release-pull-request-workflow-runs.ts';

type WorkflowJobResult = {
    readonly conclusion: string | undefined;
    readonly name: string;
    readonly address: string | undefined;
};

type WorkflowRunResult = {
    readonly conclusion: string | undefined;
    readonly databaseIdentifier: number;
    readonly jobs: readonly WorkflowJobResult[];
    readonly address: string | undefined;
};

type CancelActiveDispatchedWorkflowRunsInput = {
    readonly branch: string;
    readonly workflowFile: string;
};

type DeleteActionRequiredPullRequestRunsInput = {
    readonly branch: string;
    readonly headHash: string;
};

type DispatchWorkflowInput = {
    readonly reference: string;
    readonly workflowFile: string;
};

type FindDispatchedWorkflowRunInput = {
    readonly branch: string;
    readonly headHash: string;
    readonly workflowFile: string;
};

type RawWorkflowRun = ReleaseWorkflowRun & {
    readonly conclusion: string | null;
    readonly html_url?: string | null | undefined;
    readonly status: string | null;
};

type RawWorkflowJob = {
    readonly conclusion: string | null;
    readonly html_url?: string | null | undefined;
    readonly name: string;
};

export type RequestContext = {
    readonly headers: Readonly<Record<string, string>>;
    readonly owner: string;
    readonly repository: string;
};

export type ReleasePullRequestWorkflowClient = {
    readonly cancelActiveDispatchedWorkflowRuns: (
        input: CancelActiveDispatchedWorkflowRunsInput
    ) => Promise<readonly number[]>;
    readonly deleteActionRequiredPullRequestRuns: (
        input: DeleteActionRequiredPullRequestRunsInput
    ) => Promise<readonly number[]>;
    readonly dispatchWorkflow: (input: DispatchWorkflowInput) => Promise<void>;
    readonly findDispatchedWorkflowRun: (input: FindDispatchedWorkflowRunInput) => Promise<WorkflowRunLookupResult>;
    readonly readWorkflowRunResult: (runIdentifier: number) => Promise<WorkflowRunResult>;
};

export function createReleasePullRequestWorkflowClient(
    octokit: GitHubProvider,
    requestContext: RequestContext
): ReleasePullRequestWorkflowClient {
    const repositoryRequest = toGitHubRequest(requestContext);
    async function resolveRawWorkflow(identifier: string): Promise<ReleaseWorkflow> {
        const response = await resolveGitHubResponse(
            octokit.request(
                'GET /repos/{owner}/{repo}/actions/workflows',
                {
                    ...repositoryRequest,
                    per_page: 100
                }
            )
        );
        const workflows = response.data.workflows.map(function (workflow): ReleaseWorkflow {
            return { identifier: workflow.id, name: workflow.name, path: workflow.path };
        });
        const matches = workflows.filter(function (workflow) {
            return workflowMatchesIdentifier(workflow, identifier);
        });
        return selectReleaseWorkflow(identifier, matches);
    }

    return {
        async cancelActiveDispatchedWorkflowRuns(input) {
            const workflow = await resolveRawWorkflow(input.workflowFile);
            return cancelActiveDispatchedWorkflowRuns({
                branch: input.branch,
                async cancelWorkflowRun(request) {
                    return octokit.request(
                        'POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel',
                        toGitHubRequest(request)
                    );
                },
                async listWorkflowRuns(request) {
                    return octokit.request(
                        'GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs',
                        toGitHubRequest(request)
                    );
                },
                requestContext,
                workflow
            });
        },

        async deleteActionRequiredPullRequestRuns(input) {
            return deleteActionRequiredPullRequestRuns({
                branch: input.branch,
                async deleteWorkflowRun(request) {
                    return octokit.request(
                        'DELETE /repos/{owner}/{repo}/actions/runs/{run_id}',
                        toGitHubRequest(request)
                    );
                },
                headHash: input.headHash,
                async listWorkflowRunsForRepository(request) {
                    return octokit.request('GET /repos/{owner}/{repo}/actions/runs', toGitHubRequest(request));
                },
                requestContext
            });
        },

        async dispatchWorkflow(input) {
            const workflow = await resolveRawWorkflow(input.workflowFile);
            await resolveGitHubResponse(
                octokit.request(
                    'POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches',
                    {
                        ...repositoryRequest,
                        ref: input.reference,
                        workflow_id: workflow.identifier
                    }
                )
            );
        },

        async findDispatchedWorkflowRun(input) {
            const workflow = await resolveRawWorkflow(input.workflowFile);
            const workflowResponse = await resolveGitHubResponse(
                octokit.request(
                    'GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs',
                    {
                        ...repositoryRequest,
                        branch: input.branch,
                        event: 'workflow_dispatch',
                        workflow_id: workflow.identifier,
                        per_page: 100
                    }
                )
            );
            const workflowRuns = workflowResponse.data.workflow_runs as readonly RawWorkflowRun[];
            const workflowRunIdentifier = findWorkflowRunIdentifierInRuns(workflowRuns, workflow, input.headHash);
            if (workflowRunIdentifier !== undefined) {
                return {
                    event: 'workflow_dispatch',
                    observedRunIdentifiers: observedWorkflowRunIdentifiers(workflowRuns),
                    runIdentifier: workflowRunIdentifier
                };
            }

            const repositoryResponse = await resolveGitHubResponse(
                octokit.request(
                    'GET /repos/{owner}/{repo}/actions/runs',
                    {
                        ...repositoryRequest,
                        branch: input.branch,
                        event: 'workflow_dispatch',
                        per_page: 100
                    }
                )
            );
            const repositoryRuns = repositoryResponse.data.workflow_runs as readonly RawWorkflowRun[];
            return {
                event: 'workflow_dispatch',
                observedRunIdentifiers: [
                    ...observedWorkflowRunIdentifiers(workflowRuns),
                    ...observedWorkflowRunIdentifiers(repositoryRuns)
                ],
                runIdentifier: findWorkflowRunIdentifierInRuns(repositoryRuns, workflow, input.headHash)
            };
        },

        async readWorkflowRunResult(runIdentifier) {
            const workflowResponse = resolveGitHubResponse(
                octokit.request(
                    'GET /repos/{owner}/{repo}/actions/runs/{run_id}',
                    { ...repositoryRequest, run_id: runIdentifier }
                )
            );
            const jobsResponse = resolveGitHubResponse(
                octokit.request(
                    'GET /repos/{owner}/{repo}/actions/runs/{run_id}/jobs',
                    {
                        ...repositoryRequest,
                        run_id: runIdentifier,
                        per_page: 100
                    }
                )
            );
            const [ runResponse, jobResponse ] = await Promise.all([
                workflowResponse,
                jobsResponse
            ]);
            return {
                conclusion: runResponse.data.conclusion ?? undefined,
                databaseIdentifier: runIdentifier,
                jobs: jobResponse.data.jobs.map(function (job: RawWorkflowJob) {
                    return {
                        conclusion: job.conclusion ?? undefined,
                        name: job.name,
                        address: job.html_url ?? undefined
                    };
                }),
                address: runResponse.data.html_url
            };
        }
    };
}
