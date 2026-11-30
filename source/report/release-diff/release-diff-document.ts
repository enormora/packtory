import type { BuildReport } from '../aggregator/report-types.ts';
import { describePreviewResult, type PreviewResult } from '../preview/preview-result-inspectors.ts';
import type { ReleaseDiffAllResult } from '../../packtory/packtory-results.ts';
import type { PackageReleaseDiff } from './file-set-diff.ts';
import { summarizeReleaseDiff, type ReleaseDiffSummary } from './release-diff-summary.ts';

export type ReleaseDiffDocument = PreviewResult & {
    readonly title: string;
    readonly modeLabel: string;
    readonly summary: ReleaseDiffSummary;
    readonly packages: readonly PackageReleaseDiff[];
    readonly report: BuildReport;
};

type ReleaseDiffDocumentInput = {
    readonly report: BuildReport;
    readonly result: ReleaseDiffAllResult;
    readonly packages: readonly PackageReleaseDiff[];
};

function countFailedPackages(report: BuildReport): number {
    let failedPackages = 0;

    for (const packageReport of Object.values(report.packages)) {
        if (packageReport.failure !== undefined) {
            failedPackages += 1;
        }
    }

    return failedPackages;
}

export function buildReleaseDiffDocument(input: ReleaseDiffDocumentInput): ReleaseDiffDocument {
    const { report, result, packages } = input;
    const failedPackages = countFailedPackages(report);
    return {
        title: 'Packtory release diff',
        modeLabel: 'vs registry latest',
        ...describePreviewResult(result),
        summary: summarizeReleaseDiff(packages, failedPackages),
        packages,
        report
    };
}
