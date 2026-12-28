import { formatFailedReleaseChecks } from './failed-release-checks.ts';
import { toPreparedReleaseFile, type PreparedReleaseFile } from './release-output-files.ts';
import {
    loadPlannedRelease,
    prepareReleaseChangelogs,
    type PlannedRelease,
    type ReleasePreparationDependencies
} from './release-preparation.ts';
import type { ReleasePullRequestConfiguration } from './release-pull-request-configuration.ts';
import { runConfiguredGitHubActionsContinuousIntegration } from './release-pull-request-continuous-integration.ts';
import type { ReleasePullRequestGitHubClient } from './release-pull-request-github-client.ts';

type ReleasePullRequestMaintenanceDependencies = ReleasePreparationDependencies & {
    readonly sleep: (milliseconds: number) => Promise<void>;
};

type PreparedReleaseCommit = {
    readonly baseHead: string;
    readonly files: readonly PreparedReleaseFile[];
};

function hasChangedPackages(planned: PlannedRelease): boolean {
    return planned.packages.some(function (packagePlan) {
        return packagePlan.changed;
    });
}

async function closeReleaseState(
    client: ReleasePullRequestGitHubClient,
    configuration: ReleasePullRequestConfiguration
): Promise<void> {
    await client.closeOpenReleasePullRequests({
        baseBranch: configuration.defaultBranch,
        releaseBranch: configuration.branch
    });
    await client.deleteBranch(configuration.branch);
}

async function prepareReleasePullRequest(
    dependencies: ReleasePullRequestMaintenanceDependencies,
    client: ReleasePullRequestGitHubClient,
    configuration: ReleasePullRequestConfiguration
): Promise<PreparedReleaseCommit | undefined> {
    const baseHead = await client.getBranchHeadHash(configuration.defaultBranch);
    const planned = await loadPlannedRelease(dependencies);
    if (planned === undefined) {
        throw new Error('Release preparation failed');
    }
    if (!hasChangedPackages(planned)) {
        return undefined;
    }
    const { writtenFiles } = await prepareReleaseChangelogs(dependencies, planned, true);
    return {
        baseHead,
        files: writtenFiles.map(function (file) {
            return toPreparedReleaseFile(dependencies.workingDirectory, file);
        })
    };
}

async function updateReleasePullRequest(
    dependencies: ReleasePullRequestMaintenanceDependencies,
    client: ReleasePullRequestGitHubClient,
    configuration: ReleasePullRequestConfiguration,
    releaseCommit: PreparedReleaseCommit
): Promise<number> {
    const releaseHead = await client.createCommitOnBranch({
        additions: releaseCommit.files.map(function (file) {
            return { contents: file.contentBase64, path: file.path };
        }),
        branch: configuration.branch,
        expectedHeadObjectIdentifier: releaseCommit.baseHead,
        message: configuration.commitSubject
    });
    const pullRequestNumber = await client.createOrUpdateReleasePullRequest({
        baseBranch: configuration.defaultBranch,
        body: configuration.body,
        label: configuration.label,
        releaseBranch: configuration.branch,
        title: configuration.title
    });
    const failedChecks = await runConfiguredGitHubActionsContinuousIntegration({
        client,
        configuration,
        headHash: releaseHead,
        sleep: dependencies.sleep
    });
    dependencies.log(`Release PR #${pullRequestNumber} points at ${releaseHead}`);
    if (failedChecks.length > 0) {
        dependencies.log(formatFailedReleaseChecks(pullRequestNumber, failedChecks));
        return 1;
    }
    return 0;
}

export async function maintainReleasePullRequest(
    dependencies: ReleasePullRequestMaintenanceDependencies,
    client: ReleasePullRequestGitHubClient,
    configuration: ReleasePullRequestConfiguration
): Promise<number> {
    const releaseCommit = await prepareReleasePullRequest(dependencies, client, configuration);
    if (releaseCommit === undefined) {
        await closeReleaseState(client, configuration);
        dependencies.log('No release content remains');
        return 0;
    }
    return updateReleasePullRequest(dependencies, client, configuration, releaseCommit);
}
