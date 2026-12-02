import type { PreviewArtifactNode } from '../preview/artifact-tree-builder.ts';
import type { ComparisonRow } from '../preview/workspace-import-comparison.ts';
import type { PreviewPackage } from '../preview/preview-package.ts';
import { hiddenArtifactCount, visibleArtifactTree } from '../preview/artifact-visibility.ts';
import { renderArtifactNode } from './terminal-artifact-renderer.ts';
import { renderPackage } from './terminal-package-renderer.ts';
import type { Colors } from './terminal-preview-renderer-shared.ts';

export function renderPackageSummary(previewPackage: PreviewPackage): string {
    const files = previewPackage.tree.filter(function (node) {
        return node.type === 'file';
    });
    const generated = files
        .filter(function (node) {
            return node.artifact.status === 'generated';
        })
        .length;
    const failure = previewPackage.failure === undefined
        ? ''
        : `; failure ${previewPackage.failure.stage}: ${previewPackage.failure.message}`;
    const counts = [
        `${previewPackage.artifactCounts.changed} transformed`,
        `${generated} generated`,
        `${previewPackage.eliminatedSourceFiles.length} removed`
    ]
        .join(', ');
    return `${previewPackage.name}: ${counts}${failure}`;
}

function renderComparison(comparisonRows: readonly ComparisonRow[], allFiles: boolean): string {
    const rows = comparisonRows.filter(function (row) {
        return allFiles || row.status !== 'unchanged';
    });
    const hidden = comparisonRows.length - rows.length;
    const changes = rows.map(function (row) {
        return `${row.label}: ${row.before} -> ${row.after}`;
    });
    return [ ...changes, `${hidden} unchanged comparison rows hidden` ].join('\n');
}

function renderSources(sourceTree: readonly PreviewArtifactNode[], allFiles: boolean, colors: Colors): string {
    return visibleArtifactTree(sourceTree, allFiles)
        .map(function (node) {
            return renderArtifactNode(node, colors);
        })
        .join('\n');
}

export function renderWorkspacePackage(previewPackage: PreviewPackage, allFiles: boolean, colors: Colors): string {
    const { sourceTree, comparisonRows } = previewPackage;
    const tree = visibleArtifactTree(previewPackage.tree, allFiles);
    const unavailable = 'Comparison unavailable';
    const [ sources, comparison ] = sourceTree === undefined
        ? [ unavailable, unavailable ]
        : [
            renderSources(sourceTree, allFiles, colors),
            comparisonRows === undefined ? unavailable : renderComparison(comparisonRows, allFiles)
        ];
    return [
        renderPackage({ ...previewPackage, tree }, colors),
        `${hiddenArtifactCount(previewPackage.tree, allFiles)} unchanged output files hidden`,
        'Workspace sources',
        sources,
        'API and dependencies',
        comparison
    ]
        .join('\n');
}
