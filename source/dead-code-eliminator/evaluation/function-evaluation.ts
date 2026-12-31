import type { SourceFile } from 'ts-morph';
import { intrinsicUndefined } from './global-reference.ts';
import { evaluateFunctionBody } from './function-scope-evaluation.ts';
import { functionIsSynchronous, type LocalFunction } from './call-target.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { primitiveResult } from './abstract-value.ts';
import type { EvaluatedValue } from './primitive-value.ts';
import { evaluateFunctionCall } from './function-call-evaluation.ts';
import { createFunctionContext } from './function-context.ts';

export type FunctionEvaluation = {
    readonly bodyValue: (target: LocalFunction) => EvaluatedValue | undefined;
    readonly callValue: (
        target: LocalFunction,
        values: readonly EvaluatedValue[],
        readConstant: EvaluationContext['readConstant']
    ) => EvaluatedValue | undefined;
};

export function createFunctionEvaluation(source: SourceFile): FunctionEvaluation {
    const contextFor = createFunctionContext(source);
    return {
        bodyValue(target) {
            const context = contextFor(function (identifier) {
                return intrinsicUndefined(identifier) ? { value: undefined } : undefined;
            });
            return context === undefined
                ? undefined
                : primitiveResult(evaluateFunctionBody(target, context));
        },
        callValue(target, values, readConstant) {
            const context = functionIsSynchronous(target) ? contextFor(readConstant) : undefined;
            return context === undefined ? undefined : primitiveResult(evaluateFunctionCall(target, values, context));
        }
    };
}
