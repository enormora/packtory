import path from 'node:path';
import type {
    PullRequestLogConfiguration,
    PullRequestChangedFile,
    PullRequest,
    PullRequestWithLabel,
    PullRequestLogEngine
} from '../changelog/pull-request-log.ts';
import type { ReleasePlanPackage } from './packtory-results.ts';
import { isPackageManifestInputPath } from './changelog-source-attribution.ts';
import { expandChangelogSourceFilesForHistory } from './changelog-source-file-history.ts';
import {
    dependencyUpdateLabel,
    pullRequestTitleMentionsDependency,
    mergePullRequests,
    type ChangelogTarget
} from './changelog-target.ts';

export type ChangelogTargetCollectionInput = {
    readonly changelogSourceFileRootsByPackageName: ReadonlyMap<string, readonly string[]>;
    readonly explicitBaseReference: string | undefined;
    readonly githubRepository: string;
    readonly packageTagFormat: string | undefined;
    readonly pullRequestLogConfiguration: PullRequestLogConfiguration;
    readonly pullRequestLogEngine: Pick<PullRequestLogEngine, PullRequestCollectionMethods[number]>;
    readonly targetScopedLabelPattern: string | undefined;
};

type CollectedPullRequests = {
    readonly manifestDependencyPullRequests: readonly PullRequestWithLabel[];
    readonly pullRequests: readonly PullRequestWithLabel[];
};

type PullRequestTargetContext = {
    readonly changedFilesByPullRequest: ReadonlyMap<number, readonly PullRequestChangedFile[]>;
    readonly dependencyPullRequestIdentifiers: ReadonlySet<number>;
    readonly targetSourceFiles: ReadonlySet<string>;
};

type PullRequestCollectionMethods = readonly [
    'collectMergedPullRequests',
    'filterPullRequestsByTargetFiles',
    'readPullRequestChangedFiles',
    'resolveChangelogBaseReference',
    'resolveLatestSemverChangelogBaseReference',
    'resolvePullRequestLabels'
];

function emptyChangelogSourceFileRoots(): readonly string[] {
    return new Array<string>();
}

function changelogSourceFileRootsForPackage(
    changelogSourceFileRootsByPackageName: ReadonlyMap<string, readonly string[]>,
    packageName: string
): readonly string[] {
    const sourceFileRoots = changelogSourceFileRootsByPackageName.get(packageName);
    if (sourceFileRoots === undefined) {
        return emptyChangelogSourceFileRoots();
    }
    return sourceFileRoots;
}

function selectManifestDependencyPullRequests(
    packagePlan: ReleasePlanPackage,
    pullRequests: readonly PullRequest[],
    changedFilesByPullRequest: ReadonlyMap<number, readonly PullRequestChangedFile[]>
): readonly PullRequest[] {
    return pullRequests.filter(function (pullRequest) {
        const changedFiles = changedFilesByPullRequest.get(pullRequest.identifier);
        return (
            changedFiles !== undefined &&
            changedFiles.some(function (changedFile) {
                return isPackageManifestInputPath(changedFile.path);
            }) &&
            packagePlan.changelogDependencyNames.some(function (dependencyName) {
                return pullRequestTitleMentionsDependency(pullRequest, dependencyName);
            })
        );
    });
}

function targetFilePath(file: PullRequestChangedFile): string {
    return file.path.split(path.sep).join('/');
}

function touchesPackageManifestInput(changedFiles: readonly PullRequestChangedFile[]): boolean {
    return changedFiles.some(function (changedFile) {
        return isPackageManifestInputPath(targetFilePath(changedFile));
    });
}

function touchesNonManifestTargetSource(
    changedFiles: readonly PullRequestChangedFile[],
    targetSourceFiles: ReadonlySet<string>
): boolean {
    return changedFiles.some(function (changedFile) {
        const filePath = targetFilePath(changedFile);
        return targetSourceFiles.has(filePath) && !isPackageManifestInputPath(filePath);
    });
}

function shouldKeepPackagePullRequest(
    pullRequest: PullRequestWithLabel,
    context: PullRequestTargetContext
): boolean {
    if (
        context.dependencyPullRequestIdentifiers.has(pullRequest.identifier) ||
        pullRequest.label !== dependencyUpdateLabel()
    ) {
        return true;
    }

    const changedFiles = context.changedFilesByPullRequest.get(pullRequest.identifier) ?? [];
    return touchesNonManifestTargetSource(changedFiles, context.targetSourceFiles) ||
        !touchesPackageManifestInput(changedFiles);
}

async function resolveBaseReferenceFor(
    pullRequestLogEngine: ChangelogTargetCollectionInput['pullRequestLogEngine'],
    packagePlan: ReleasePlanPackage,
    input: Pick<ChangelogTargetCollectionInput, 'explicitBaseReference' | 'packageTagFormat'>
): Promise<string> {
    if (input.explicitBaseReference === undefined && packagePlan.artifactState === 'first-publish') {
        const baseReference = await pullRequestLogEngine.resolveLatestSemverChangelogBaseReference();
        return baseReference.reference;
    }

    const baseReference = await pullRequestLogEngine.resolveChangelogBaseReference({
        packageName: packagePlan.name,
        previousVersion: packagePlan.previousVersion,
        previousGitHead: packagePlan.previousGitHead,
        packageTagFormat: input.packageTagFormat,
        explicitBaseReference: input.explicitBaseReference
    });
    return baseReference.reference;
}

async function collectTargetPullRequests(
    input: ChangelogTargetCollectionInput,
    packagePlan: ReleasePlanPackage,
    ignoredAttributionPaths: readonly string[]
): Promise<CollectedPullRequests> {
    const baseReference = await resolveBaseReferenceFor(input.pullRequestLogEngine, packagePlan, input);
    const pullRequests = await input.pullRequestLogEngine.collectMergedPullRequests({
        githubRepository: input.githubRepository,
        baseReference
    });
    const changedFilesByPullRequest = await input.pullRequestLogEngine.readPullRequestChangedFiles({
        githubRepository: input.githubRepository,
        pullRequests
    });
    const targetSourceFiles = expandChangelogSourceFilesForHistory({
        changedFilesByPullRequest,
        packagePlan,
        sourceFileRoots: changelogSourceFileRootsForPackage(
            input.changelogSourceFileRootsByPackageName,
            packagePlan.name
        )
    });
    const packagePullRequests = input.pullRequestLogEngine.filterPullRequestsByTargetFiles({
        targetName: packagePlan.name,
        targetSourceFiles,
        pullRequests,
        changedFilesByPullRequest,
        ignoredAttributionPaths
    });
    const dependencyPullRequests = selectManifestDependencyPullRequests(
        packagePlan,
        pullRequests,
        changedFilesByPullRequest
    );
    const dependencyPullRequestIdentifiers = new Set(
        dependencyPullRequests.map(function (pullRequest) {
            return pullRequest.identifier;
        })
    );
    const labeledPullRequests = await input.pullRequestLogEngine.resolvePullRequestLabels({
        githubRepository: input.githubRepository,
        configuration: input.pullRequestLogConfiguration,
        pullRequests: mergePullRequests([ ...packagePullRequests, ...dependencyPullRequests ]),
        targetName: packagePlan.name,
        targetScopedLabelPattern: input.targetScopedLabelPattern
    });

    return {
        manifestDependencyPullRequests: labeledPullRequests.filter(function (pullRequest) {
            return dependencyPullRequestIdentifiers.has(pullRequest.identifier);
        }),
        pullRequests: labeledPullRequests.filter(function (pullRequest) {
            return shouldKeepPackagePullRequest(pullRequest, {
                changedFilesByPullRequest,
                dependencyPullRequestIdentifiers,
                targetSourceFiles: new Set(targetSourceFiles)
            });
        })
    };
}

export async function createChangelogTarget(
    input: ChangelogTargetCollectionInput,
    packagePlan: ReleasePlanPackage,
    ignoredAttributionPaths: readonly string[]
): Promise<ChangelogTarget> {
    const pullRequests = await collectTargetPullRequests(input, packagePlan, ignoredAttributionPaths);
    return {
        packagePlan,
        manifestDependencyPullRequests: pullRequests.manifestDependencyPullRequests,
        pullRequests: pullRequests.pullRequests
    };
}
