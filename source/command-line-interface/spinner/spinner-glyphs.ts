import { bold, green, red } from 'yoctocolors';
import type { SlotState } from './spinner-shared-state.ts';

const spinnerFrames = '⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏';
const successSymbol = bold(green('✔'));
const failureSymbol = bold(red('✖'));

type EscapeSequence = '';
type CursorToColumnZero = '\r';
type ClearEntireLine = `${EscapeSequence}[2K`;

const escapeSequence: EscapeSequence = '';
export const cursorToColumnZero: CursorToColumnZero = '\r';
export const clearEntireLine: ClearEntireLine = `${escapeSequence}[2K`;

type LineSnapshot = {
    readonly state: SlotState;
    readonly label: string;
    readonly message: string;
};

export function cursorUp(lines: number): string {
    return `${escapeSequence}[${lines}A`;
}

function selectGlyph(state: SlotState, frameIndex: number): string {
    if (state === 'succeeded') {
        return successSymbol;
    }
    if (state === 'failed' || state === 'canceled') {
        return failureSymbol;
    }
    return spinnerFrames.charAt(frameIndex % spinnerFrames.length);
}

function truncateToColumns(line: string, columns: number): string {
    if (columns <= 0) {
        return line;
    }
    return line.slice(0, columns);
}

export function formatLine(
    snapshot: LineSnapshot,
    frameIndex: number,
    columns: number
): string {
    const glyph = selectGlyph(snapshot.state, frameIndex);
    const composed = `${glyph} ${snapshot.label}: ${snapshot.message}`;
    return truncateToColumns(composed, columns);
}
