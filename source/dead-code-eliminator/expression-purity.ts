import type { ts } from 'ts-morph';
import { computeOnce } from '../common/compute-once.ts';
import { createRuntimeSourceEvaluation, type SourceEvaluation } from './evaluation/constant-evaluation.ts';
import { unwrapExpression } from './expression-unwrapping.ts';
import type { ExpressionPurityChecker } from './imported-expression-origin.ts';

export function createExpressionPurityChecker(): ExpressionPurityChecker {
    const evaluations = new WeakMap<ts.SourceFile, SourceEvaluation>();
    return function (expression) {
        const source = expression.getSourceFile();
        const evaluation = computeOnce(evaluations, source.compilerNode, function () {
            return createRuntimeSourceEvaluation(source);
        });
        return evaluation.knownValue(unwrapExpression(expression)) !== undefined;
    };
}
