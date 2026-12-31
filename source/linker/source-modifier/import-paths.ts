import type { NonEmptyTuple } from 'type-fest';
import { map } from 'remeda';
import type { Project, SourceFile } from 'ts-morph';
import {
    applySourceTextEdits,
    toSourceMapTransform,
    type SourceMapTransform
} from '../../source-transformation/text-edits.ts';
import { getModuleReferenceLiterals } from '../../dependency-scanner/module-reference-literals.ts';
import { resolveTypescriptModuleFilePath } from '../../dependency-scanner/typescript-module-resolution.ts';
import type { ImportPathReplacement } from '../replacement-lookup.ts';
import { isNonEmpty } from '../../common/non-empty.ts';

type Replacements = ReadonlyMap<string, ImportPathReplacement>;

export type ImportPathDependencyReference = {
    readonly name: string;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

type LiteralEdit = {
    readonly start: number;
    readonly end: number;
    readonly reference: ImportPathDependencyReference;
};

type UnchangedImportPaths = {
    readonly content: string;
    readonly dependencyReferences: readonly [];
    readonly sourceMapTransform: undefined;
};
type RewrittenImportPaths = {
    readonly content: string;
    readonly dependencyReferences: NonEmptyTuple<ImportPathDependencyReference>;
    readonly sourceMapTransform: SourceMapTransform;
};
export type ImportPathReplacementResult = RewrittenImportPaths | UnchangedImportPaths;

function collectImportPathEdits(sourceFile: SourceFile, replacements: Replacements): readonly LiteralEdit[] {
    const literals = getModuleReferenceLiterals(sourceFile);
    const edits = literals.flatMap<LiteralEdit>(function replacementEdits(literal) {
        const resolvedFilePath = resolveTypescriptModuleFilePath({
            moduleSpecifier: literal.getLiteralValue(),
            containingSourceFile: sourceFile,
            containingFilePath: sourceFile.getFilePath()
        });
        if (resolvedFilePath === undefined) {
            return [];
        }
        const replacement = replacements.get(resolvedFilePath);
        if (replacement === undefined) {
            return [];
        }
        return {
            start: literal.getStart() + 1,
            end: literal.getEnd() - 1,
            reference: {
                name: replacement.packageName,
                sourceSpecifier: literal.getLiteralValue(),
                emittedSpecifier: replacement.emittedSpecifier
            }
        };
    });
    return edits.toSorted(function (left, right) {
        return left.start - right.start;
    });
}

function applyEdits(sourceContent: string, edits: NonEmptyTuple<LiteralEdit>): RewrittenImportPaths {
    const transform = applySourceTextEdits(
        sourceContent,
        edits.map(function (edit) {
            return { start: edit.start, end: edit.end, content: edit.reference.emittedSpecifier };
        })
    );
    return {
        content: transform.transformedCode,
        dependencyReferences: map(edits, function (edit) {
            return edit.reference;
        }),
        sourceMapTransform: toSourceMapTransform(transform)
    };
}

function unchangedImportPaths(content: string): UnchangedImportPaths {
    return { content, dependencyReferences: [], sourceMapTransform: undefined };
}

export function replaceImportPathsWithTransform(
    project: Pick<Project, 'getSourceFile'> | undefined,
    inputFilePath: string,
    sourceContent: string,
    replacements: Replacements
): ImportPathReplacementResult {
    if (project === undefined || replacements.size === 0) {
        return unchangedImportPaths(sourceContent);
    }
    const sourceFile = project.getSourceFile(inputFilePath);
    if (sourceFile === undefined) {
        return unchangedImportPaths(sourceContent);
    }
    const edits = collectImportPathEdits(sourceFile, replacements);
    return isNonEmpty(edits) ? applyEdits(sourceContent, edits) : unchangedImportPaths(sourceContent);
}
