import { Node as TypeScriptMorphNode } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import type { ExecutableFunction, LocalFunction } from './call-target.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluated } from './primitive-value.ts';
import { evaluateFunctionInScope } from './function-scope-evaluation.ts';
import { createNumberIdentity, primitiveArguments, createCallResults, type CallResults } from './call-result-cache.ts';
import { sourceIsStrict } from './declaration-binding-stability.ts';
import { createLocalScope } from './local-scope.ts';

export type CalleeEvaluation = (
    target: LocalFunction,
    argumentValues: readonly AbstractValue[],
    context: EvaluationContext
) => AbstractValue | undefined;

function plainCallThis(target: ExecutableFunction, context: EvaluationContext): AbstractValue | undefined {
    if (TypeScriptMorphNode.isArrowFunction(target)) {
        return context.thisValue;
    }
    return sourceIsStrict(target.getSourceFile()) ? evaluated(undefined) : undefined;
}

export function evaluateFunctionCall(
    target: LocalFunction,
    values: readonly AbstractValue[],
    context: EvaluationContext
): AbstractValue | undefined {
    return evaluateFunctionInScope(target, values, context, {
        scope: createLocalScope(new Map()),
        thisValue: plainCallThis(target, context)
    });
}

export function createCalleeEvaluation(): CalleeEvaluation {
    const functions = new WeakMap<LocalFunction, CallResults>();
    const numberIdentity = createNumberIdentity();
    return function (target, values, context) {
        const invoke = function (): AbstractValue | undefined {
            return evaluateFunctionCall(target, values, context);
        };
        const argumentsToEvaluate = primitiveArguments(values);
        if (argumentsToEvaluate === undefined) {
            return invoke();
        }
        const root = functions.get(target) ?? createCallResults(numberIdentity);
        functions.set(target, root);
        return argumentsToEvaluate
            .reduce(function (current, value) {
                return current.argument(value);
            }, root)
            .evaluate(invoke);
    };
}
