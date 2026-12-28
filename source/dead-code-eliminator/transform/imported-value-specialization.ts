import { Node as TypeScriptMorphNode, type Expression, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import type { SourcePreparation } from '../../source-transformation/source-preparation.ts';
import type { SourceTextEdit } from '../../source-transformation/text-edits.ts';
import type { PrimitiveEvaluator } from '../evaluation/constant-evaluation.ts';
import { hasDynamicScope } from '../dynamic-scope.ts';
import { expressionIsValueRead } from './expression-read.ts';
import { primitiveSource } from './primitive-source.ts';

function mayUseImportedValue(node: TypeScriptMorphNodeType): node is Expression {
    return TypeScriptMorphNode.isIdentifier(node) || TypeScriptMorphNode.isPropertyAccessExpression(node) ||
        TypeScriptMorphNode.isCallExpression(node) || TypeScriptMorphNode.isElementAccessExpression(node);
}

export function specializeImportedValues(preparation: SourcePreparation, evaluateImport: PrimitiveEvaluator): void {
    const { sourceFile } = preparation;
    if (hasDynamicScope(sourceFile)) {
        return;
    }
    const edits: SourceTextEdit[] = [];
    sourceFile.forEachDescendant(function (expression, traversal) {
        if (!mayUseImportedValue(expression) || !expressionIsValueRead(expression)) {
            return;
        }
        const result = evaluateImport(expression);
        if (result === undefined) {
            return;
        }
        edits.push({ start: expression.getStart(), end: expression.getEnd(), content: `(${primitiveSource(result)})` });
        traversal.skip();
    });
    preparation.applyEdits(edits);
}
