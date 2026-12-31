import { resolveGitHubResponse } from './github-application-programming-interface-request.ts';
import type { GitHubProvider } from './github-provider.ts';
import type { RequestContext } from './release-pull-request-requests.ts';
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
    type WorkflowRunLookupResult
} from './release-pull-request-workflow-runs.ts';
import { createReleaseWorkflowRequests } from './release-workflow-requests.ts';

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
    const requests = createReleaseWorkflowRequests(octokit, requestContext);

    async function resolveRawWorkflow(identifier: string): Promise<ReleaseWorkflow> {
        const response = await resolveGitHubResponse(requests.listWorkflows());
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
                cancelWorkflowRun: requests.cancelWorkflowRun,
                listWorkflowRuns: requests.listWorkflowRuns,
                requestContext,
                workflow
            });
        },

        async deleteActionRequiredPullRequestRuns(input) {
            return deleteActionRequiredPullRequestRuns({
                branch: input.branch,
                deleteWorkflowRun: requests.deleteWorkflowRun,
                headHash: input.headHash,
                listWorkflowRunsForRepository: requests.listWorkflowRunsForRepository,
                requestContext
            });
        },

        async dispatchWorkflow(input) {
            const workflow = await resolveRawWorkflow(input.workflowFile);
            await resolveGitHubResponse(requests.dispatchWorkflow(workflow.identifier, input.reference));
        },

        async findDispatchedWorkflowRun(input) {
            const workflow = await resolveRawWorkflow(input.workflowFile);
            const workflowResponse = await resolveGitHubResponse(
                requests.listDispatchedWorkflowRuns(input.branch, workflow.identifier)
            );
            const workflowRuns = workflowResponse.data.workflow_runs;
            const workflowRunIdentifier = findWorkflowRunIdentifierInRuns(workflowRuns, workflow, input.headHash);
            if (workflowRunIdentifier !== undefined) {
                return {
                    event: 'workflow_dispatch',
                    observedRunIdentifiers: observedWorkflowRunIdentifiers(workflowRuns),
                    runIdentifier: workflowRunIdentifier
                };
            }

            const repositoryResponse = await resolveGitHubResponse(requests.listDispatchedRuns(input.branch));
            const repositoryRuns = repositoryResponse.data.workflow_runs;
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
            const [ runResponse, jobResponse ] = await Promise.all([
                resolveGitHubResponse(requests.getWorkflowRun(runIdentifier)),
                resolveGitHubResponse(requests.listWorkflowRunJobs(runIdentifier))
            ]);
            return {
                conclusion: runResponse.data.conclusion ?? undefined,
                databaseIdentifier: runIdentifier,
                jobs: jobResponse.data.jobs.map(function (job) {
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
