import { Node as TypeScriptMorphNode, type Expression, type SourceFile } from 'ts-morph';
import {
    createBundleRuntimeSourceEvaluation,
    createRuntimeSourceEvaluation,
    type PrimitiveEvaluator
} from '../evaluation/constant-evaluation.ts';
import { readsPackageImport } from '../evaluation/package-import-value.ts';

function isPackageChainReceiver(expression: Expression): boolean {
    const parent = expression.getParent();
    const isChainLink = TypeScriptMorphNode.isPropertyAccessExpression(parent) ||
        TypeScriptMorphNode.isElementAccessExpression(parent);
    return isChainLink && parent.getExpression() === expression && readsPackageImport(expression);
}

export function createSpecializationEvaluator(sourceFile: SourceFile): PrimitiveEvaluator {
    const evaluate = createRuntimeSourceEvaluation(sourceFile).primitiveValue;
    const evaluateWithinChain = createBundleRuntimeSourceEvaluation(sourceFile).primitiveValue;
    return function (expression) {
        return isPackageChainReceiver(expression) ? evaluateWithinChain(expression) : evaluate(expression);
    };
}
