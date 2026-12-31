import type { SourceFile } from 'ts-morph';
import { createCallEvaluator } from './callee-evaluation.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { createEvaluationContext } from './initial-evaluation-context.ts';
import { sourceIsEvaluable } from './evaluable-source.ts';

export function createFunctionContext(source: SourceFile): (
    readConstant: EvaluationContext['readConstant']
) => EvaluationContext | undefined {
    let sourceIsSafe: boolean | null = null;
    let evaluateCall: ReturnType<typeof createCallEvaluator> | null = null;
    return function (readConstant) {
        sourceIsSafe = sourceIsSafe ?? sourceIsEvaluable(source);
        if (!sourceIsSafe) {
            return undefined;
        }
        evaluateCall = evaluateCall ?? createCallEvaluator(source);
        return createEvaluationContext(evaluateCall(), readConstant);
    };
}
