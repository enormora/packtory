import type { PackageReleaseDiffStateView } from './file-set-diff.ts';

export type ReleaseDiffSummary = {
    readonly totalPackages: number;
    readonly changedPackages: number;
    readonly firstPublishPackages: number;
    readonly unchangedPackages: number;
    readonly failedPackages: number;
    readonly addedFiles: number;
    readonly removedFiles: number;
    readonly modifiedFiles: number;
};

export function summarizeReleaseDiff(
    packages: readonly PackageReleaseDiffStateView[],
    failedPackages: number
): ReleaseDiffSummary {
    const counts = {
        states: { changed: 0, 'first-publish': 0, unchanged: 0 },
        files: { addedFiles: 0, removedFiles: 0, modifiedFiles: 0 }
    };
    for (const packageDiff of packages) {
        counts.states[packageDiff.state] += 1;
        counts.files.addedFiles += packageDiff.files.added.length;
        counts.files.removedFiles += packageDiff.files.removed.length;
        counts.files.modifiedFiles += packageDiff.files.modified.length;
    }
    return {
        totalPackages: packages.length + failedPackages,
        changedPackages: counts.states.changed,
        firstPublishPackages: counts.states['first-publish'],
        unchangedPackages: counts.states.unchanged,
        failedPackages,
        ...counts.files
    };
}
