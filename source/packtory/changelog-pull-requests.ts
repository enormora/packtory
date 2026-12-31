import type { PullRequestWithLabel } from '../changelog/pull-request-log.ts';
import { releaseAnalysisClassification, type ReleasePlanPackage } from './packtory-results.ts';
import {
    dependencyUpdateLabel,
    pullRequestTitleMentionsDependency,
    mergePullRequests,
    type ChangelogTarget,
    type ChangelogDependencyUpdate
} from './changelog-target.ts';

function dependencyUpdateTitleFor(update: ChangelogDependencyUpdate): string {
    return `Update ${update.name} to ${update.version}`;
}

function dependencyUpdateTitle(packagePlan: ReleasePlanPackage): string {
    const [ update, ...others ] = packagePlan.changelogDependencyUpdates;
    return update === undefined || others.length > 0 ? 'Update dependencies' : dependencyUpdateTitleFor(update);
}

export function syntheticDependencyPullRequestIdentifier(): 0 {
    return 0;
}

function isDependencyOnlyTarget(target: ChangelogTarget): boolean {
    return target.packagePlan.releaseClassification === releaseAnalysisClassification.dependencyOnly;
}

function syntheticDependencyPullRequestFor(update: ChangelogDependencyUpdate): PullRequestWithLabel {
    return {
        identifier: syntheticDependencyPullRequestIdentifier(),
        title: dependencyUpdateTitleFor(update),
        label: dependencyUpdateLabel()
    };
}

function manifestPullRequestsForUpdate(
    target: ChangelogTarget,
    update: ChangelogDependencyUpdate
): readonly PullRequestWithLabel[] {
    return target.manifestDependencyPullRequests.filter(function (pullRequest) {
        return pullRequestTitleMentionsDependency(pullRequest, update.name);
    });
}

function dependencyUpdatePullRequestsFor(target: ChangelogTarget): readonly PullRequestWithLabel[] {
    return mergePullRequests(
        target.packagePlan.changelogDependencyUpdates.flatMap(function (update) {
            const manifestPullRequests = manifestPullRequestsForUpdate(target, update);
            return manifestPullRequests.length > 0
                ? manifestPullRequests
                : [ syntheticDependencyPullRequestFor(update) ];
        })
    );
}

function dependencyUpdatePullRequestIdentifiersFor(target: ChangelogTarget): ReadonlySet<number> {
    return new Set(
        target.packagePlan.changelogDependencyUpdates.flatMap(function (update) {
            return manifestPullRequestsForUpdate(target, update).map(function (pullRequest) {
                return pullRequest.identifier;
            });
        })
    );
}

function unmatchedManifestDependencyPullRequestsFor(target: ChangelogTarget): readonly PullRequestWithLabel[] {
    const dependencyUpdatePullRequestIdentifiers = dependencyUpdatePullRequestIdentifiersFor(target);
    return target.manifestDependencyPullRequests.filter(function (pullRequest) {
        return !dependencyUpdatePullRequestIdentifiers.has(pullRequest.identifier);
    });
}

function nonManifestPullRequestsFor(target: ChangelogTarget): readonly PullRequestWithLabel[] {
    const manifestPullRequestIdentifiers = new Set(
        target.manifestDependencyPullRequests.map(function (pullRequest) {
            return pullRequest.identifier;
        })
    );
    return target.pullRequests.filter(function (pullRequest) {
        return !manifestPullRequestIdentifiers.has(pullRequest.identifier);
    });
}

function dependencyOnlyChangelogPullRequestsFor(target: ChangelogTarget): readonly PullRequestWithLabel[] {
    if (
        target.packagePlan.changelogDependencyUpdates.length > 0 &&
        target.manifestDependencyPullRequests.length === 0
    ) {
        return [
            {
                identifier: syntheticDependencyPullRequestIdentifier(),
                title: dependencyUpdateTitle(target.packagePlan),
                label: dependencyUpdateLabel()
            }
        ];
    }

    const pullRequests = target.manifestDependencyPullRequests.length > 0
        ? target.manifestDependencyPullRequests
        : target.pullRequests;
    return pullRequests.map(function (pullRequest) {
        return {
            ...pullRequest,
            title: dependencyUpdateTitle(target.packagePlan),
            label: dependencyUpdateLabel()
        };
    });
}

export function changelogPullRequestsFor(target: ChangelogTarget): readonly PullRequestWithLabel[] {
    if (isDependencyOnlyTarget(target)) {
        return dependencyOnlyChangelogPullRequestsFor(target);
    }

    return [
        ...nonManifestPullRequestsFor(target),
        ...dependencyUpdatePullRequestsFor(target),
        ...unmatchedManifestDependencyPullRequestsFor(target)
    ];
}
