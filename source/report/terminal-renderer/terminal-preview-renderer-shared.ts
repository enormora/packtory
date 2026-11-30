import { bold, dim, green, red, yellow } from 'yoctocolors';
import { previewResultType } from '../../packtory/packtory-results.ts';
import { previewDiffLineType, type PreviewDiffLine } from '../preview/preview-document-diff.ts';
import type { FailedPreview } from '../preview/preview-result-inspectors.ts';

export type Colors = {
    readonly bold: (value: string) => string;
    readonly dim: (value: string) => string;
    readonly green: (value: string) => string;
    readonly red: (value: string) => string;
    readonly yellow: (value: string) => string;
};

const terminalControl = {
    bold: { open: 1, close: 22 },
    dim: { open: 2, close: 22 },
    green: { open: 32, close: 39 },
    red: { open: 31, close: 39 },
    yellow: { open: 33, close: 39 }
} as const;

function identity(value: string): string {
    return value;
}

function withTerminalControl(openCode: number, closeCode: number): (value: string) => string {
    return function (value) {
        return `\u{1B}[${openCode}m${value}\u{1B}[${closeCode}m`;
    };
}

function createDisabledColors(): Colors {
    return { bold: identity, dim: identity, green: identity, red: identity, yellow: identity };
}

export function createColors(enabled: boolean | undefined): Colors {
    if (enabled === true) {
        return {
            bold: withTerminalControl(terminalControl.bold.open, terminalControl.bold.close),
            dim: withTerminalControl(terminalControl.dim.open, terminalControl.dim.close),
            green: withTerminalControl(terminalControl.green.open, terminalControl.green.close),
            red: withTerminalControl(terminalControl.red.open, terminalControl.red.close),
            yellow: withTerminalControl(terminalControl.yellow.open, terminalControl.yellow.close)
        };
    }
    if (enabled === undefined) {
        return { bold, dim, green, red, yellow };
    }
    return createDisabledColors();
}

export function renderDiffLine(line: PreviewDiffLine, colors: Colors): string {
    if (line.type === previewDiffLineType.add) {
        return colors.green(line.text);
    }
    if (line.type === previewDiffLineType.remove) {
        return colors.red(line.text);
    }
    return line.text;
}

type FailureDocumentHeader = Pick<FailedPreview, 'issues' | 'resultType'> & {
    readonly title: string;
    readonly modeLabel: string;
};

const failureHeadings: Record<FailureDocumentHeader['resultType'], string> = {
    [previewResultType.configuration]: 'Configuration issues',
    [previewResultType.checks]: 'Check failures',
    [previewResultType.partial]: 'Package failures'
};

export function renderFailureDocumentHeader(document: FailureDocumentHeader, colors: Colors): readonly string[] {
    const chip = `[${document.modeLabel}]`;
    return [
        `${colors.bold(document.title)} ${colors.yellow(chip)}`,
        colors.red(failureHeadings[document.resultType]),
        ...document.issues.map(function (issue) {
            return `- ${issue}`;
        })
    ];
}
