import semver from 'semver';
import type {
    PullRequestLogConfiguration,
    PullRequestWithLabel,
    PullRequestLogEngine,
    PullRequestLogEngineOptions
} from '../changelog/pull-request-log.ts';
import type { VersionProvider } from '../configuration/manual-versioning-settings.ts';
import type { PacktoryConfiguration } from '../configuration/configuration.ts';
import type { VersionSourceResolver } from '../packtory/map-configuration.ts';
import { changesPublishedPackage, type PublishedPackageChanges } from '../packtory/published-pull-requests.ts';
import { formatGitHubRepositoryName } from './runner/github-repository.ts';
import {
    createPullRequestLogConfiguration
} from './runner/changelog-pull-request-log-configuration.ts';

type EnvironmentVariableName = 'GH_TOKEN' | 'GITHUB_TOKEN';

type VersioningEngineOperations = [
    'collectMergedPullRequests',
    'filterPullRequestsByTargetFiles',
    'readPullRequestChangedFiles',
    'readPullRequestManifestFields',
    'resolveChangelogBaseReference',
    'resolvePullRequestLabels'
][number];
type VersioningEngine = Pick<PullRequestLogEngine, VersioningEngineOperations>;

export type PullRequestLabelVersionSourceDependencies = {
    readonly createPullRequestLogEngine: (options: Readonly<PullRequestLogEngineOptions>) => VersioningEngine;
    readonly readEnvironmentVariable: (name: EnvironmentVariableName) => string | undefined;
    readonly readPackageInformation: () => Promise<Readonly<Record<string, unknown>>>;
    readonly workingDirectory: string;
};

type VersioningPullRequests = {
    readonly attributed: readonly PullRequestWithLabel[];
    readonly changingPublishedPackage: readonly PullRequestWithLabel[];
};
type PublishedPackageSelection =
    Pick<
        PublishedPackageChanges,
        'changedFilesByPullRequest' | 'targetSourceFiles'
    > &
    {
        readonly baseReference: string;
        readonly changedManifestFields: readonly string[] | undefined;
        readonly pullRequests: readonly PullRequestWithLabel[];
    };
type VersionBumpLevel = keyof PullRequestLogConfiguration['versionBumps'];

function orderedVersionBumpLevels(): readonly VersionBumpLevel[] {
    return [ 'major', 'minor', 'patch' ];
}

function readGitHubToken(
    dependencies: Pick<PullRequestLabelVersionSourceDependencies, 'readEnvironmentVariable'>
): string | undefined {
    return dependencies.readEnvironmentVariable('GH_TOKEN') ?? dependencies.readEnvironmentVariable('GITHUB_TOKEN');
}

function createEngine(
    dependencies: PullRequestLabelVersionSourceDependencies,
    configuration: PullRequestLogConfiguration
): VersioningEngine {
    return dependencies.createPullRequestLogEngine({
        githubToken: readGitHubToken(dependencies),
        workingDirectory: dependencies.workingDirectory,
        configuration
    });
}

function selectVersionBumpLevel(
    pullRequests: readonly PullRequestWithLabel[],
    versionBumps: PullRequestLogConfiguration['versionBumps']
): VersionBumpLevel | undefined {
    const labels = new Set(
        pullRequests.map(function (pullRequest) {
            return pullRequest.label;
        })
    );
    return orderedVersionBumpLevels().find(function (level) {
        return versionBumps[level].some(function (label) {
            return labels.has(label);
        });
    });
}

function incrementVersion(version: string, level: VersionBumpLevel): string {
    const nextVersion = semver.inc(version, level);
    if (nextVersion === null) {
        throw new Error(`Failed to increment version "${version}"`);
    }
    return nextVersion;
}

function selectNextVersion(
    currentVersion: string,
    pullRequests: VersioningPullRequests,
    versionBumps: PullRequestLogConfiguration['versionBumps']
): string {
    const versionBumpLevel = selectVersionBumpLevel(pullRequests.changingPublishedPackage, versionBumps) ??
        selectVersionBumpLevel(pullRequests.attributed, versionBumps);
    return versionBumpLevel === undefined ? currentVersion : incrementVersion(currentVersion, versionBumpLevel);
}

async function selectPullRequestsChangingPublishedPackage(
    pullRequestLogEngine: Pick<VersioningEngine, 'readPullRequestManifestFields'>,
    input: PublishedPackageSelection
): Promise<readonly PullRequestWithLabel[]> {
    const { baseReference, changedFilesByPullRequest, changedManifestFields, pullRequests, targetSourceFiles } = input;
    if (changedManifestFields === undefined) {
        return pullRequests;
    }
    const manifestFieldsByPullRequest = await pullRequestLogEngine.readPullRequestManifestFields({ baseReference });
    return pullRequests.filter(function (pullRequest) {
        return changesPublishedPackage(pullRequest, {
            changedFilesByPullRequest,
            manifestFieldsByPullRequest,
            publishedManifestFields: changedManifestFields,
            targetSourceFiles
        });
    });
}

export function createPullRequestLabelVersionSourceResolver(
    dependencies: PullRequestLabelVersionSourceDependencies
): VersionSourceResolver {
    async function collectLabeledPullRequests(
        input: Parameters<VersionProvider>[0],
        changelogSettings: PacktoryConfiguration['changelog'],
        pullRequestLogConfiguration: PullRequestLogConfiguration
    ): Promise<VersioningPullRequests> {
        const packageInformation = await dependencies.readPackageInformation();
        const githubRepository = formatGitHubRepositoryName(packageInformation);
        const pullRequestLogEngine = createEngine(dependencies, pullRequestLogConfiguration);
        const baseReference = await pullRequestLogEngine.resolveChangelogBaseReference({
            packageName: input.packageName,
            previousVersion: input.currentVersion,
            previousGitHead: undefined,
            packageTagFormat: changelogSettings?.packageTagFormat,
            explicitBaseReference: changelogSettings?.explicitBaseReference
        });
        const pullRequests = await pullRequestLogEngine.collectMergedPullRequests({
            githubRepository,
            baseReference: baseReference.reference
        });
        const changedFilesByPullRequest = await pullRequestLogEngine.readPullRequestChangedFiles({
            githubRepository,
            pullRequests
        });
        const targetPullRequests = pullRequestLogEngine.filterPullRequestsByTargetFiles({
            targetName: input.packageName,
            targetSourceFiles: input.targetSourceFiles,
            pullRequests,
            changedFilesByPullRequest,
            ignoredAttributionPaths: input.ignoredAttributionPaths
        });
        const attributed = await pullRequestLogEngine.resolvePullRequestLabels({
            githubRepository,
            configuration: pullRequestLogConfiguration,
            pullRequests: targetPullRequests,
            targetName: input.packageName,
            targetScopedLabelPattern: changelogSettings?.targetScopedLabelPattern
        });
        return {
            attributed,
            changingPublishedPackage: await selectPullRequestsChangingPublishedPackage(pullRequestLogEngine, {
                baseReference: baseReference.reference,
                changedFilesByPullRequest,
                changedManifestFields: input.changedManifestFields,
                pullRequests: attributed,
                targetSourceFiles: input.targetSourceFiles
            })
        };
    }

    return function (sourceInput): VersionProvider {
        return async function (input) {
            if (input.currentVersion === undefined) {
                return '0.0.1';
            }
            const changelogSettings = sourceInput.packtoryConfiguration.changelog;
            const pullRequestLogConfiguration = createPullRequestLogConfiguration(changelogSettings);
            return selectNextVersion(
                input.currentVersion,
                await collectLabeledPullRequests(input, changelogSettings, pullRequestLogConfiguration),
                pullRequestLogConfiguration.versionBumps
            );
        };
    };
}
