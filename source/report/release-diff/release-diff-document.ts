import type { ReleaseDiffAllResult } from '../../packtory/packtory-results.ts';
import { succeededResultsFrom } from '../../packtory/partial-result.ts';
import type { BuildReport } from '../aggregator/report-types.ts';
import { describePreviewResult, type PreviewResult } from '../preview/preview-result-inspectors.ts';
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
    readonly packageName: string | undefined;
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
    const { report, result, packageName } = input;
    const completed = succeededResultsFrom(result);
    const packages = packageName === undefined ? completed : completed.filter(function (entry) {
        return entry.name === packageName;
    });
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
