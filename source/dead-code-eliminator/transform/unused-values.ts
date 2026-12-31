import type {
    SourceFile
} from 'ts-morph';
import type { SourceTextEdit } from '../../source-transformation/text-edits.ts';
import { applySourcePreparation, type SourcePreparation } from '../../source-transformation/source-preparation.ts';
import { hasDynamicScope } from '../dynamic-scope.ts';
import { createUnusedValueResolver } from '../evaluation/unused-value-effects.ts';
import type { ExpressionPurityChecker } from '../imported-expression-origin.ts';
import { runtimeSourceIsValid } from '../runtime-source-validity.ts';
import { unusedStatementEdits } from './unused-statement-edits.ts';

function unusedValueEdits(sourceFile: SourceFile, isPure: ExpressionPurityChecker): readonly SourceTextEdit[] {
    const resolveUnused = createUnusedValueResolver(sourceFile, isPure);
    const changes: SourceTextEdit[] = [];
    sourceFile.forEachDescendant(function (node, traversal) {
        const edits = unusedStatementEdits(node, resolveUnused, isPure);
        if (edits.length === 0) {
            return;
        }
        changes.push(...edits);
        traversal.skip();
    });
    return changes;
}

export function removeUnusedValues(preparation: SourcePreparation, isPure: ExpressionPurityChecker): void {
    const { sourceFile } = preparation;
    if (hasDynamicScope(sourceFile) || !runtimeSourceIsValid(sourceFile)) {
        return;
    }
    applySourcePreparation(preparation, function (source) {
        return unusedValueEdits(source, isPure);
    });
}
