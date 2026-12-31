import type { NonEmptyTuple } from 'type-fest';
import type { Endpoints } from '@octokit/types';
import { isDefined, isIncludedIn } from 'remeda';
import { resolveGitHubResponse } from './github-application-programming-interface-request.ts';
import {
    readWorkflowRunIdentifier,
    type ReleaseWorkflow,
    type ReleaseWorkflowRun
} from './release-pull-request-workflow-runs.ts';

type WorkflowRunStatus = NonNullable<Endpoints['GET /repos/{owner}/{repo}/actions/runs']['parameters']['status']>;
type RawWorkflowRun = ReleaseWorkflowRun & {
    readonly conclusion: string | null;
    readonly status: string | null;
};
export type WorkflowRunsResponse = {
    readonly data: {
        readonly workflow_runs: readonly RawWorkflowRun[];
    };
};
type RequestContext = {
    readonly headers: Readonly<Record<string, string>>;
    readonly owner: string;
    readonly repository: string;
};
type WorkflowRunLookupInput = RequestContext & {
    readonly branch: string;
    readonly event: 'workflow_dispatch';
    readonly per_page: typeof workflowRunsPageSize;
    readonly workflow_id: number;
};
type PullRequestRunLookupInput = RequestContext & {
    readonly branch: string;
    readonly event: 'pull_request';
    readonly per_page: typeof workflowRunsPageSize;
};
type RunMutationInput = RequestContext & {
    readonly run_id: number;
};
type ListWorkflowRuns = (input: WorkflowRunLookupInput) => Promise<WorkflowRunsResponse>;
type ListWorkflowRunsForRepository = (input: PullRequestRunLookupInput) => Promise<WorkflowRunsResponse>;
type CancelWorkflowRun = (input: RunMutationInput) => Promise<unknown>;
type DeleteWorkflowRun = (input: RunMutationInput) => Promise<unknown>;

export type CancelActiveDispatchedWorkflowRunsInput = {
    readonly branch: string;
    readonly cancelWorkflowRun: CancelWorkflowRun;
    readonly listWorkflowRuns: ListWorkflowRuns;
    readonly requestContext: RequestContext;
    readonly workflow: ReleaseWorkflow;
};
export type DeleteActionRequiredPullRequestRunsInput = {
    readonly branch: string;
    readonly deleteWorkflowRun: DeleteWorkflowRun;
    readonly headHash: string;
    readonly listWorkflowRunsForRepository: ListWorkflowRunsForRepository;
    readonly requestContext: RequestContext;
};

const workflowRunsPageSize = 100;
const approvalWaitingWorkflowRunStatuses: NonEmptyTuple<WorkflowRunStatus> = [ 'pending', 'requested', 'waiting' ];
const scheduledWorkflowRunStatuses: NonEmptyTuple<WorkflowRunStatus> = [ 'in_progress', 'queued' ];

function workflowRunWaitsForApproval(run: RawWorkflowRun): boolean {
    return isIncludedIn(run.status, approvalWaitingWorkflowRunStatuses);
}

function dispatchedWorkflowRunIsActive(run: RawWorkflowRun): boolean {
    return run.event === 'workflow_dispatch' &&
        (isIncludedIn(run.status, scheduledWorkflowRunStatuses) || workflowRunWaitsForApproval(run));
}

function releasePullRequestRunNeedsApproval(run: RawWorkflowRun, headHash: string): boolean {
    return (
        run.event === 'pull_request' &&
        run.head_sha === headHash &&
        (run.conclusion === 'action_required' || workflowRunWaitsForApproval(run))
    );
}

export async function cancelActiveDispatchedWorkflowRuns(
    input: CancelActiveDispatchedWorkflowRunsInput
): Promise<readonly number[]> {
    const response = await resolveGitHubResponse(
        input.listWorkflowRuns({
            ...input.requestContext,
            branch: input.branch,
            event: 'workflow_dispatch',
            per_page: workflowRunsPageSize,
            workflow_id: input.workflow.identifier
        })
    );
    const activeRunIdentifiers = response
        .data
        .workflow_runs
        .filter(dispatchedWorkflowRunIsActive)
        .map(readWorkflowRunIdentifier)
        .filter(isDefined);
    for (const runIdentifier of activeRunIdentifiers) {
        await resolveGitHubResponse(
            input.cancelWorkflowRun({
                ...input.requestContext,
                run_id: runIdentifier
            })
        );
    }
    return activeRunIdentifiers;
}

export async function deleteActionRequiredPullRequestRuns(
    input: DeleteActionRequiredPullRequestRunsInput
): Promise<readonly number[]> {
    const response = await resolveGitHubResponse(
        input.listWorkflowRunsForRepository({
            ...input.requestContext,
            branch: input.branch,
            event: 'pull_request',
            per_page: workflowRunsPageSize
        })
    );
    const blockedRunIdentifiers = response
        .data
        .workflow_runs
        .filter(function (run) {
            return releasePullRequestRunNeedsApproval(run, input.headHash);
        })
        .map(readWorkflowRunIdentifier)
        .filter(isDefined);
    for (const runIdentifier of blockedRunIdentifiers) {
        await resolveGitHubResponse(
            input.deleteWorkflowRun({
                ...input.requestContext,
                run_id: runIdentifier
            })
        );
    }
    return blockedRunIdentifiers;
}
