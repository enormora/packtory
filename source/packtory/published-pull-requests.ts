import type { PullRequestChangedFile, PullRequestWithLabel } from '../changelog/pull-request-log.ts';
import type { PullRequestManifestFields } from '../changelog/pull-request-manifest-history.ts';
import { packageManifestFilePath } from '../common/package-layout.ts';
import { isPackageManifestInputPath } from './changelog-source-attribution.ts';

export function dependencyUpdateLabel(): string {
    return 'upgrade';
}

export type PublishedPackageChanges = {
    readonly changedFilesByPullRequest: ReadonlyMap<number, readonly PullRequestChangedFile[]>;
    readonly manifestFieldsByPullRequest: PullRequestManifestFields;
    readonly publishedManifestFields: readonly string[];
    readonly targetSourceFiles: readonly string[];
};

function repositoryPaths(changedFiles: readonly PullRequestChangedFile[]): readonly string[] {
    return changedFiles.flatMap(function (file) {
        return file.previousPath === undefined ? file.path : [ file.path, file.previousPath ];
    });
}

function touchesPackageSource(filePaths: readonly string[], targetSourceFiles: readonly string[]): boolean {
    return filePaths.some(function (filePath) {
        return targetSourceFiles.includes(filePath) && !isPackageManifestInputPath(filePath);
    });
}

function changesPublishedManifest(pullRequest: PullRequestWithLabel, changes: PublishedPackageChanges): boolean {
    const manifestFields = changes.manifestFieldsByPullRequest.get(pullRequest.identifier);
    return manifestFields === undefined || manifestFields.some(function (field) {
        return changes.publishedManifestFields.includes(field);
    });
}

export function changesPublishedPackage(pullRequest: PullRequestWithLabel, changes: PublishedPackageChanges): boolean {
    const filePaths = repositoryPaths(changes.changedFilesByPullRequest.get(pullRequest.identifier) ?? []);
    if (touchesPackageSource(filePaths, changes.targetSourceFiles)) {
        return true;
    }
    if (filePaths.includes(packageManifestFilePath)) {
        return changesPublishedManifest(pullRequest, changes);
    }
    return pullRequest.label !== dependencyUpdateLabel() || !filePaths.some(isPackageManifestInputPath);
}
