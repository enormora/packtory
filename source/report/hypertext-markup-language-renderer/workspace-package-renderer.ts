import type { ComparisonRow } from '../preview/workspace-import-comparison.ts';
import type { PreviewPackage } from '../preview/preview-package.ts';
import type { PreviewArtifactNode } from '../preview/artifact-tree-builder.ts';
import { hiddenArtifactCount, visibleArtifactTree } from '../preview/artifact-visibility.ts';
import { renderArtifactNode } from './artifact-tree-renderer.ts';
import { escapeHypertextMarkupLanguage as escapeMarkup } from './hypertext-markup-language-escaping.ts';

function renderTree(tree: readonly PreviewArtifactNode[], allFiles: boolean): string {
    return `<ul class="tree">${visibleArtifactTree(tree, allFiles).map(renderArtifactNode).join('')}</ul>`;
}

function renderTreeChoices(tree: readonly PreviewArtifactNode[]): string {
    return `<div class="tree-changes">${renderTree(tree, false)}<p>${
        hiddenArtifactCount(tree, false)
    } unchanged files hidden</p></div><div class="tree-all">${renderTree(tree, true)}</div>`;
}

function renderComparison(comparisonRows: readonly ComparisonRow[]): string {
    let hidden = 0;
    const rows = comparisonRows.map(function (row) {
        const unchanged = row.status === 'unchanged';
        if (unchanged) {
            hidden += 1;
        }
        return `<tr class="${unchanged ? 'unchanged-row' : 'changed-row'}"><th scope="row">${
            escapeMarkup(row.label)
        }</th><td>${escapeMarkup(row.before)}</td><td>${escapeMarkup(row.after)}</td></tr>`;
    });
    return `<p class="tree-changes">${hidden} unchanged comparison rows hidden</p>` +
        '<table><thead><tr><th scope="col">API or dependency</th><th scope="col">Workspace</th>' +
        `<th scope="col">Package</th></tr></thead><tbody>${rows.join('')}</tbody></table>`;
}

export function renderWorkspaceComparison(previewPackage: PreviewPackage): string {
    const { sourceTree, comparisonRows, tree } = previewPackage;
    const unavailable = '<p>Comparison unavailable</p>';
    const [ sources, comparison ] = sourceTree === undefined
        ? [ unavailable, unavailable ]
        : [
            renderTreeChoices(sourceTree),
            comparisonRows === undefined ? unavailable : renderComparison(comparisonRows)
        ];
    const workspace = `<section class="package-block"><h3>Workspace sources</h3>${sources}</section>`;
    const artifacts = `<section class="package-block"><h3>Artifacts</h3>${renderTreeChoices(tree)}</section>`;
    const dependencyComparison = `<section class="package-block"><h3>API and dependencies</h3>${comparison}</section>`;
    return `<div class="paired-trees">${workspace}${artifacts}</div>${dependencyComparison}`;
}
