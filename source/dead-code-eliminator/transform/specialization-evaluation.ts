import { Node as TypeScriptMorphNode, type Expression, type SourceFile } from 'ts-morph';
import {
    createBundleRuntimeSourceEvaluation,
    createRuntimeSourceEvaluation,
    type PrimitiveEvaluator
} from '../evaluation/constant-evaluation.ts';
import { callNeverReturnsPrimitive } from '../evaluation/never-primitive-result.ts';
import { readsPackageImport } from '../evaluation/package-import-value.ts';

export type SpecializationEvaluations = {
    readonly standalone: PrimitiveEvaluator;
    readonly withinPackageChain: PrimitiveEvaluator;
};

function isPackageChainReceiver(expression: Expression): boolean {
    const parent = expression.getParent();
    const isChainLink = TypeScriptMorphNode.isPropertyAccessExpression(parent) ||
        TypeScriptMorphNode.isElementAccessExpression(parent);
    return isChainLink && parent.getExpression() === expression && readsPackageImport(expression);
}

export function sourceSpecializationEvaluations(sourceFile: SourceFile): SpecializationEvaluations {
    return {
        standalone: createRuntimeSourceEvaluation(sourceFile).primitiveValue,
        withinPackageChain: createBundleRuntimeSourceEvaluation(sourceFile).primitiveValue
    };
}

export function createSpecializationEvaluator(evaluations: SpecializationEvaluations): PrimitiveEvaluator {
    return function (expression) {
        if (TypeScriptMorphNode.isCallExpression(expression) && callNeverReturnsPrimitive(expression)) {
            return undefined;
        }
        return isPackageChainReceiver(expression)
            ? evaluations.withinPackageChain(expression)
            : evaluations.standalone(expression);
    };
}
