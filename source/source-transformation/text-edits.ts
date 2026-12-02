import { diffChars } from 'diff';
import { buildLineIndex, type LineIndex } from './line-index.ts';

export type PositionAtom = {
    readonly originalStart: number;
    readonly originalEnd: number;
    readonly newStart: number;
};

export type TextTransformMap = {
    readonly originalCode: string;
    readonly transformedCode: string;
    readonly atoms: readonly PositionAtom[];
};

export type SourceMapTransform = {
    readonly originalLineIndex: LineIndex;
    readonly transformedLineIndex: LineIndex;
    readonly atoms: readonly PositionAtom[];
};

export type SourceMapTransformSequence = readonly [SourceMapTransform, ...(readonly SourceMapTransform[])];

export type SourceTextEdit = {
    readonly start: number;
    readonly end: number;
    readonly content: string;
};

function validateSourceTextEdit(edit: SourceTextEdit): void {
    if (![ edit.start, edit.end ].every(Number.isInteger)) {
        throw new TypeError('Edit index must be an integer');
    }
}

export function retainedTextRanges(originalLength: number, edits: readonly SourceTextEdit[]): readonly PositionAtom[] {
    const atoms: PositionAtom[] = [];
    let originalOffset = 0;
    let displacement = 0;
    for (const edit of edits) {
        validateSourceTextEdit(edit);
        atoms.push({ originalStart: originalOffset, originalEnd: edit.start, newStart: originalOffset + displacement });
        displacement += edit.content.length - (edit.end - edit.start);
        originalOffset = edit.end;
    }
    atoms.push({ originalStart: originalOffset, originalEnd: originalLength, newStart: originalOffset + displacement });
    return atoms;
}

export function applySourceTextEdits(originalCode: string, edits: readonly SourceTextEdit[]): TextTransformMap {
    const atoms = retainedTextRanges(originalCode.length, edits);
    const transformedCode = atoms
        .flatMap(function (atom, index) {
            return [ originalCode.slice(atom.originalStart, atom.originalEnd), edits[index]?.content ?? '' ];
        })
        .join('');
    return { originalCode, transformedCode, atoms };
}

export function buildTextTransformMap(originalCode: string, transformedCode: string): TextTransformMap {
    let originalOffset = 0;
    const edits = diffChars(originalCode, transformedCode).flatMap(function (change): SourceTextEdit | readonly [] {
        const start = originalOffset;
        if (change.added) {
            return { start, end: start, content: change.value };
        }
        originalOffset += change.value.length;
        return change.removed ? { start, end: originalOffset, content: '' } : [];
    });
    return { originalCode, transformedCode, atoms: retainedTextRanges(originalCode.length, edits) };
}

export function toSourceMapTransform(textTransform: TextTransformMap): SourceMapTransform {
    return {
        originalLineIndex: buildLineIndex(textTransform.originalCode),
        transformedLineIndex: buildLineIndex(textTransform.transformedCode),
        atoms: textTransform.atoms
    };
}

function findAtomFor(atoms: readonly PositionAtom[], offset: number): PositionAtom | undefined {
    return atoms.find(function (atom) {
        return offset >= atom.originalStart && offset < atom.originalEnd;
    });
}

export function translateGeneratedOffset(offset: number, atoms: readonly PositionAtom[]): number | undefined {
    const atom = findAtomFor(atoms, offset);
    if (atom === undefined) {
        return undefined;
    }
    return atom.newStart + (offset - atom.originalStart);
}
