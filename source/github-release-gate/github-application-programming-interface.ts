import { isDefined } from 'remeda';
import {
    createGitHubRepositoryClient,
    type GitHubRepositoryClient,
    type PullRequestResponse,
    type TimelineEventResponse,
    type WorkflowRunResponse
} from './github-repository-client.ts';
import {
    selectPullRequestActivityAt,
    type MainContinuousIntegrationRunStatus,
    type PullRequestActivity,
    type PullRequestTimelineEvent
} from './release-gate.ts';
import type { GitHubRepositoryContext } from './runner-configuration.ts';

export type GitHubReleaseGateApplicationProgrammingInterface = {
    readonly getMainBranchHeadHash: () => Promise<string>;
    readonly getMainContinuousIntegrationRunStatus: (
        continuousIntegrationWorkflowFile: string,
        headHash: string
    ) => Promise<MainContinuousIntegrationRunStatus>;
    readonly getOpenPullRequestActivities: () => Promise<readonly PullRequestActivity[]>;
};

function parseTimestamp(timestamp: string): Date {
    const date = new Date(timestamp);

    if (Number.isNaN(date.getTime())) {
        throw new TypeError(`Invalid timestamp: ${timestamp}`);
    }

    return date;
}

async function requireActiveWorkflow(client: GitHubRepositoryClient, workflowFile: string): Promise<void> {
    const workflow = await client.getWorkflow(workflowFile);
    const expectedPath = `.github/workflows/${workflowFile}`;
    if (workflow.path !== expectedPath || workflow.state !== 'active') {
        const expectation = `Invalid CI workflow ${workflowFile}: expected active ${expectedPath}`;
        throw new Error(`${expectation}, got ${workflow.state} ${workflow.path}`);
    }
}

function selectRunStatus(
    runs: readonly WorkflowRunResponse[],
    headHash: string
): MainContinuousIntegrationRunStatus {
    const matchingRuns = runs.filter(function (run) {
        return run.head_sha === headHash && run.event === 'push';
    });
    const successfulRun = matchingRuns.find(function (run) {
        return run.conclusion === 'success';
    });

    if (successfulRun !== undefined) {
        return {
            kind: 'success',
            run: {
                hypertextMarkupLanguageAddress: successfulRun.html_url,
                updatedAt: parseTimestamp(successfulRun.updated_at)
            }
        };
    }

    const hasUnfinishedRun = matchingRuns.some(function (run) {
        return run.status !== 'completed';
    });
    return { kind: hasUnfinishedRun ? 'in_progress' : 'missing' };
}

function toTimelineEvent(event: TimelineEventResponse): PullRequestTimelineEvent | undefined {
    const timestamp = event.event === 'committed' ? event.committer?.date : event.created_at ?? undefined;
    if (timestamp === undefined) {
        return undefined;
    }
    return { createdAt: parseTimestamp(timestamp), event: event.event };
}

function toPullRequestActivity(
    pullRequest: PullRequestResponse,
    timeline: readonly TimelineEventResponse[]
): PullRequestActivity {
    const timelineEvents = timeline.map(toTimelineEvent).filter(isDefined);
    return {
        number: pullRequest.number,
        hypertextMarkupLanguageAddress: pullRequest.html_url,
        activityAt: selectPullRequestActivityAt(parseTimestamp(pullRequest.created_at), timelineEvents)
    };
}

export function createGitHubReleaseGateApplicationProgrammingInterface(
    fetchImplementation: typeof globalThis.fetch,
    context: GitHubRepositoryContext
): GitHubReleaseGateApplicationProgrammingInterface {
    const client = createGitHubRepositoryClient(fetchImplementation, context);

    return {
        async getMainBranchHeadHash() {
            const branch = await client.getDefaultBranch();
            return branch.commit.sha;
        },

        async getMainContinuousIntegrationRunStatus(continuousIntegrationWorkflowFile, headHash) {
            await requireActiveWorkflow(client, continuousIntegrationWorkflowFile);
            const runs = await client.listDefaultBranchPushRuns(continuousIntegrationWorkflowFile, headHash);
            return selectRunStatus(runs, headHash);
        },

        async getOpenPullRequestActivities() {
            const openPullRequests = await client.listOpenPullRequests();
            return Promise.all(
                openPullRequests.map(async function (pullRequest) {
                    return toPullRequestActivity(pullRequest, await client.listTimelineEvents(pullRequest.number));
                })
            );
        }
    };
}
