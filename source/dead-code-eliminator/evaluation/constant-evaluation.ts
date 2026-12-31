import type { Node as TypeScriptMorphNode, Expression, SourceFile } from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { createConstantBindingValues } from './constant-binding.ts';
import {
    createBoundedEvaluator,
    createOptimisticBoundedEvaluator,
    type BoundedEvaluator
} from './bounded-evaluation.ts';
import type { EvaluatedValue } from './primitive-value.ts';
import { primitiveResult, type AbstractValue } from './abstract-value.ts';
import { createBundleRuntimeBoundedEvaluator, createRuntimeBoundedEvaluator } from './runtime-evaluation.ts';
import { shareableConstantValue } from './shareable-constant.ts';
import { localReadHasNoEffects } from './constant-availability.ts';

export type PrimitiveEvaluator = (expression: Expression) => EvaluatedValue | undefined;
export type SourceEvaluation = {
    readonly knownValue: (expression: TypeScriptMorphNode) => AbstractValue | undefined;
    readonly primitiveValue: (node: TypeScriptMorphNode) => EvaluatedValue | undefined;
    readonly canDiscard: (expression: Expression) => boolean;
};

export function createSourceEvaluations<Value>(
    evaluateSource: (source: SourceFile) => Value
): (source: SourceFile) => Value {
    const evaluations = new WeakMap<SourceFile, Value>();
    return function (source) {
        const evaluation = evaluations.get(source) ?? evaluateSource(source);
        evaluations.set(source, evaluation);
        return evaluation;
    };
}

function sourceEvaluation(
    sourceFile: SourceFile,
    createEvaluator: typeof createBoundedEvaluator
): SourceEvaluation {
    let bounded: BoundedEvaluator | null = null;
    function evaluate(node: TypeScriptMorphNode): AbstractValue | undefined {
        if (bounded === null) {
            const values = createConstantBindingValues(sourceFile, function (expression, declaration) {
                return shareableConstantValue(declaration, expression, evaluate(expression));
            });
            bounded = createEvaluator(sourceFile, values);
        }
        return bounded(node);
    }
    return {
        knownValue: evaluate,
        primitiveValue(expression) {
            return primitiveResult(evaluate(expression));
        },
        canDiscard(expression) {
            return localReadHasNoEffects(unwrapExpression(expression)) || evaluate(expression) !== undefined;
        }
    };
}

export function createSourceEvaluation(sourceFile: SourceFile): SourceEvaluation {
    return sourceEvaluation(sourceFile, createBoundedEvaluator);
}

export function createOptimisticSourceEvaluation(sourceFile: SourceFile): SourceEvaluation {
    return sourceEvaluation(sourceFile, createOptimisticBoundedEvaluator);
}

export function createRuntimeSourceEvaluation(sourceFile: SourceFile): SourceEvaluation {
    return sourceEvaluation(sourceFile, createRuntimeBoundedEvaluator);
}

export function createBundleRuntimeSourceEvaluation(sourceFile: SourceFile): SourceEvaluation {
    return sourceEvaluation(sourceFile, createBundleRuntimeBoundedEvaluator);
}
