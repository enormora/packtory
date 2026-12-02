import type { ReleaseDiffDocument } from '../release-diff/release-diff-document.ts';
import type { FailedPreview } from '../preview/preview-result-inspectors.ts';
import { renderReleaseDiffPackage } from './terminal-release-diff-package-renderer.ts';
import { createColors, renderFailureDocumentHeader, type Colors } from './terminal-preview-renderer-shared.ts';

type TerminalReleaseDiffRendererOptions = {
    readonly color?: boolean | undefined;
    readonly filesOnly?: boolean | undefined;
};

function renderDocumentSummary(document: ReleaseDiffDocument, colors: Colors): string {
    const packageLine = `${document.summary.totalPackages} package(s) · ` +
        `${document.summary.changedPackages} changed · ` +
        `${document.summary.firstPublishPackages} first-publish · ` +
        `${document.summary.unchangedPackages} unchanged · ` +
        `${document.summary.failedPackages} failed`;
    const fileLine = `${document.summary.addedFiles} files added · ` +
        `${document.summary.removedFiles} removed · ` +
        `${document.summary.modifiedFiles} modified`;
    const indentedFileLine = `            · ${fileLine}`;
    return `${colors.dim(packageLine)}\n${colors.dim(indentedFileLine)}`;
}

function renderDocumentHeader(document: ReleaseDiffDocument, colors: Colors): string {
    const chip = `[${document.modeLabel}]`;
    return `${colors.bold(document.title)}  ${colors.yellow(chip)}`;
}

function renderIssuesSection(document: ReleaseDiffDocument, colors: Colors): string | undefined {
    if (document.issues.length === 0) {
        return undefined;
    }

    return `${colors.red('Issues')}\n${
        document
            .issues
            .map(function (issue) {
                return `- ${issue}`;
            })
            .join('\n')
    }`;
}

export function renderTerminalReleaseDiff(
    document: ReleaseDiffDocument,
    options: TerminalReleaseDiffRendererOptions = {}
): string {
    const colors = createColors(options.color);
    const sections = [ renderDocumentHeader(document, colors), renderDocumentSummary(document, colors) ];
    const issuesSection = renderIssuesSection(document, colors);

    if (issuesSection !== undefined) {
        sections.push(issuesSection);
    }
    for (const packageDiff of document.packages) {
        sections.push(renderReleaseDiffPackage(packageDiff, colors, {
            filesOnly: Boolean(options.filesOnly)
        }));
    }

    return `${sections.join('\n\n')}\n`;
}

export type FailureReleaseDiffDocument = FailedPreview & ReleaseDiffDocument;

export function renderFailureOnlyTerminalReleaseDiff(
    document: FailureReleaseDiffDocument,
    options: TerminalReleaseDiffRendererOptions = {}
): string {
    const colors = createColors(options.color);
    const lines = renderFailureDocumentHeader(document, colors);
    return `${lines.join('\n')}\n`;
}
