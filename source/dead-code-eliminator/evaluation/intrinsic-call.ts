import type { CallExpression } from 'ts-morph';
import { isPrimitiveResult, type AbstractValue, type Allocation } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { globalPathOf } from './global-path.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { evaluateComputedKey } from './property-key-evaluation.ts';

const symbolCounts = new WeakMap<Allocation, number>();

export function symbolsCreatedIn(allocation: Allocation): number {
    return symbolCounts.get(allocation) ?? 0;
}

function createSymbol(argumentValues: readonly AbstractValue[], allocation: Allocation): AbstractValue | undefined {
    const [ description ] = argumentValues;
    if (description !== undefined && !isPrimitiveResult(description)) {
        return undefined;
    }
    symbolCounts.set(allocation, symbolsCreatedIn(allocation) + 1);
    return { value: Symbol('evaluated symbol') };
}

export function evaluateIntrinsicCall(
    call: CallExpression,
    argumentValues: readonly AbstractValue[],
    context: EvaluationContext
): AbstractValue | undefined {
    const calleePath = globalPathOf(call.getExpression(), function (key) {
        return evaluateComputedKey(key, context);
    });
    return calleePath?.join('.') === 'Symbol' && intrinsicIntegrityOf(call.getSourceFile()).isIntact(calleePath)
        ? createSymbol(argumentValues, context.allocation)
        : undefined;
}
