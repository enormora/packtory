import type { ArtifactStatus } from '../../progress/progress-broadcaster.ts';
import type { PackageReport } from '../aggregator/report-types.ts';
import { buildArtifactTree, type PreviewArtifact, type PreviewArtifactNode } from './artifact-tree-builder.ts';
import type { ComparisonRow } from './workspace-import-comparison.ts';
import { compareWorkspace } from './workspace-snapshot-comparison.ts';

type WorkspaceWithSourceTree = {
    readonly sourceTree: readonly PreviewArtifactNode[];
    readonly comparisonRows: readonly ComparisonRow[] | undefined;
};
type WorkspaceWithoutSourceTree = {
    readonly sourceTree: undefined;
    readonly comparisonRows: undefined;
};
export type WorkspaceComparison = WorkspaceWithoutSourceTree | WorkspaceWithSourceTree;

type SourcedArtifactStatus = Exclude<ArtifactStatus, 'generated'>;

function indexEmittedStatuses(artifacts: readonly PreviewArtifact[]): ReadonlyMap<string, SourcedArtifactStatus> {
    const statusesBySource = new Map<string, SourcedArtifactStatus>();
    for (const { sourcePath, status } of artifacts) {
        if (status !== 'generated' && !statusesBySource.has(sourcePath)) {
            statusesBySource.set(sourcePath, status);
        }
    }
    return statusesBySource;
}

export function buildWorkspaceComparison(
    report: PackageReport,
    artifacts: readonly PreviewArtifact[]
): WorkspaceComparison {
    const snapshot = report.workspaceSnapshot;
    if (snapshot === undefined) {
        return { sourceTree: undefined, comparisonRows: undefined };
    }
    const emittedStatuses = indexEmittedStatuses(artifacts);
    const sourceTree = buildArtifactTree(snapshot.files.map(function (file): PreviewArtifact {
        return {
            path: file.path,
            sourcePath: file.sourcePath,
            sizeBytes: file.sizeBytes,
            kind: 'source',
            status: emittedStatuses.get(file.sourcePath) ?? 'changed',
            badges: []
        };
    }));
    return {
        sourceTree,
        comparisonRows: report.packageSnapshot === undefined
            ? undefined
            : compareWorkspace(snapshot, report.packageSnapshot)
    };
}
