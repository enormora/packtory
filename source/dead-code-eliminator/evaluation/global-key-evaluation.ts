import type { Expression, SourceFile } from 'ts-morph';
import { computeOnce } from '../../common/compute-once.ts';
import { createRuntimeSourceEvaluation, type SourceEvaluation } from './constant-evaluation.ts';

const keyEvaluations = new WeakMap<SourceFile, SourceEvaluation>();

export function evaluateGlobalKey(expression: Expression): string | undefined {
    const source = expression.getSourceFile();
    const evaluation = computeOnce(keyEvaluations, source, function () {
        return createRuntimeSourceEvaluation(source);
    });
    const value = evaluation.primitiveValue(expression);
    return value === undefined ? undefined : String(value.value);
}
