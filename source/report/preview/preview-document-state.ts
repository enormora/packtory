import type { EliminatedSourceFile } from '../../progress/progress-broadcaster.ts';
import type { PackageReport } from '../aggregator/report-types.ts';
import type { ComparisonRow } from './workspace-import-comparison.ts';

export function buildVersionTransition(packageReport: PackageReport): string | undefined {
    const { version } = packageReport.decisions;
    if (version === undefined) {
        return undefined;
    }
    if (version.previousVersion === undefined) {
        return version.chosenVersion;
    }
    return `${version.previousVersion} -> ${version.chosenVersion}`;
}

export function hasMeaningfulChanges(
    hasChangedArtifacts: boolean,
    eliminatedSourceFiles: readonly EliminatedSourceFile[],
    comparisonRows: readonly ComparisonRow[] | undefined
): boolean {
    if (hasChangedArtifacts || eliminatedSourceFiles.length > 0) {
        return true;
    }
    return comparisonRows?.some(function (row) {
        return row.status === 'changed';
    }) === true;
}
