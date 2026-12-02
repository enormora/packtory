import type { SourceFile } from 'ts-morph';
import { buildTextTransformMap, type TextTransformMap } from '../../source-transformation/text-edits.ts';
import {
    processStatements,
    repairImportDeclarations,
    hasModuleSyntax,
    type RemovalPlan
} from './declaration-removal.ts';
import { removeUnusedExports } from './export-removal.ts';
import { removeRedundantEmptyStatements } from './empty-statements.ts';

export function applyRemovalPlan(sourceFile: SourceFile, plan: RemovalPlan): TextTransformMap {
    const originalCode = sourceFile.getFullText();
    const wasModule = hasModuleSyntax(sourceFile);
    removeUnusedExports(sourceFile, plan);
    processStatements(sourceFile, plan);
    repairImportDeclarations(sourceFile, plan, wasModule);
    removeRedundantEmptyStatements(sourceFile);
    return buildTextTransformMap(originalCode, sourceFile.getFullText());
}
