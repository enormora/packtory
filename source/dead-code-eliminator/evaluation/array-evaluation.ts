import {
    Node as TypeScriptMorphNode,
    type ArrayLiteralExpression,
    type Expression,
    type SpreadElement
} from 'ts-morph';
import { isDefined } from 'remeda';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { maximumEvaluationDepth, type EvaluationContext } from './evaluation-context.ts';
import { isOpaqueArrayResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { readProperty } from './object-model.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { createArrayRecord } from './allocated-record.ts';
import { knownArrayLength } from './slot-store.ts';

type ArrayEntry = AbstractValue | 'hole';

type ArrayEntries = readonly ArrayEntry[] | 'unknown-entries';

function knownArrayEntries(
    array: AbstractValue,
    site: SpreadElement,
    context: EvaluationContext
): ArrayEntries | undefined {
    const length = knownArrayLength(array, context);
    const entries = Array.from({ length: length ?? 0 }, function (_unused, index) {
        return readProperty(array, String(index), site, context);
    });
    return length !== undefined && entries.every(isDefined) ? entries : undefined;
}

function spreadEntries(element: SpreadElement, context: EvaluationContext): ArrayEntries | undefined {
    if (!intrinsicIntegrityOf(element.getSourceFile()).isIntact([ 'Array', 'prototype', '@@iterator' ])) {
        return undefined;
    }
    const value = context.evaluate(unwrapExpression(element.getExpression()), context);
    if (value === undefined || isOpaqueArrayResult(value)) {
        return value === undefined ? undefined : 'unknown-entries';
    }
    return knownArrayEntries(value, element, context);
}

function elementEntries(element: Expression, context: EvaluationContext): ArrayEntries | undefined {
    if (TypeScriptMorphNode.isOmittedExpression(element)) {
        return [ 'hole' ];
    }
    if (TypeScriptMorphNode.isSpreadElement(element)) {
        return spreadEntries(element, context);
    }
    const value = context.evaluate(element, context);
    return value === undefined ? undefined : [ value ];
}

function combineEntries(current: ArrayEntries, next: ArrayEntries): ArrayEntries {
    return current === 'unknown-entries' || next === 'unknown-entries' ? 'unknown-entries' : [ ...current, ...next ];
}

function collectEntries(array: ArrayLiteralExpression, context: EvaluationContext): ArrayEntries | undefined {
    let entries: ArrayEntries = [];
    for (const element of array.getElements()) {
        const next = context.consume() ? elementEntries(element, context) : undefined;
        if (next === undefined) {
            return undefined;
        }
        entries = combineEntries(entries, next);
    }
    return entries;
}

export function evaluateArray(array: ArrayLiteralExpression, context: EvaluationContext): AbstractValue | undefined {
    if (context.depth >= maximumEvaluationDepth) {
        return undefined;
    }
    const entries = collectEntries(array, { ...context, depth: context.depth + 1 });
    if (entries === undefined) {
        return undefined;
    }
    return entries === 'unknown-entries'
        ? opaqueResult('array')
        : { value: createArrayRecord(context.allocation, entries) };
}
