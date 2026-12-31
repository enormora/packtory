import type { PullRequest, PullRequestWithLabel } from '../changelog/pull-request-log.ts';
import type { ReleasePlanPackage } from './packtory-results.ts';

export type ChangelogTarget = {
    readonly packagePlan: ReleasePlanPackage;
    readonly manifestDependencyPullRequests: readonly PullRequestWithLabel[];
    readonly pullRequests: readonly PullRequestWithLabel[];
};

export type ChangelogDependencyUpdate = ReleasePlanPackage['changelogDependencyUpdates'][number];

export function dependencyUpdateLabel(): string {
    return 'upgrade';
}

export function pullRequestTitleMentionsDependency(pullRequest: PullRequest, dependencyName: string): boolean {
    return pullRequest.title.toLowerCase().includes(dependencyName.toLowerCase());
}

export function mergePullRequests<T extends PullRequest>(pullRequests: readonly T[]): readonly T[] {
    const pullRequestsByIdentifier = new Map(
        pullRequests.map(function (pullRequest) {
            return [ pullRequest.identifier, pullRequest ] as const;
        })
    );
    return Array.from(pullRequestsByIdentifier.values());
}
