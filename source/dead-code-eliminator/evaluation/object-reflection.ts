import { constant } from 'remeda';
import { match } from 'ts-pattern';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import {
    objectOfResult,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type PropertySlot
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { intrinsicNamedValue } from './intrinsic-value.ts';
import { evaluated } from './primitive-value.ts';
import { createOrdinaryRecord } from './allocated-record.ts';
import { slotStore, storeOf } from './slot-store.ts';
import { prototypeChain, terminalPrototypeOf } from './prototype-chain.ts';

function prototypeValue(record: AllocatedRecord, site: TypeScriptMorphNode): AbstractValue | undefined {
    const [ next ] = prototypeChain(record.prototype);
    if (next !== undefined) {
        return { value: next };
    }
    return match(terminalPrototypeOf(record.prototype))
        .with(null, function () {
            return evaluated(null);
        })
        .with('object', function () {
            return intrinsicNamedValue('Object.prototype', site);
        })
        .with('array', function () {
            return intrinsicNamedValue('Array.prototype', site);
        })
        .with('function', function () {
            return intrinsicNamedValue('Function.prototype', site);
        })
        .otherwise(constant(undefined));
}

export function prototypeOf(
    target: AbstractValue,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): AbstractValue | undefined {
    const object = objectOfResult(target);
    return object === undefined || slotStore(object, context) === undefined
        ? undefined
        : prototypeValue(object, site);
}

export function ownSlotPresence(target: AbstractValue, key: string, context: EvaluationContext): boolean | undefined {
    const store = storeOf(target, context);
    return store?.hasOwnSlot(key);
}

function descriptorRecord(slot: PropertySlot, context: EvaluationContext): AbstractValue {
    const descriptor = createOrdinaryRecord(context.allocation, 'object');
    const fields: readonly (readonly [string, AbstractValue])[] = slot.kind === 'data'
        ? [ [ 'value', slot.value ], [ 'writable', evaluated(slot.writable) ] ]
        : [ [ 'get', slot.getter ?? evaluated(undefined) ], [ 'set', slot.setter ?? evaluated(undefined) ] ];
    const attributes = [
        [ 'enumerable', evaluated(slot.enumerable) ],
        [ 'configurable', evaluated(slot.configurable) ]
    ] as const;
    for (const [ name, value ] of [ ...fields, ...attributes ]) {
        descriptor.defineSlot(name, dataSlot(value));
    }
    return { value: descriptor };
}

export function ownPropertyDescriptor(
    target: AbstractValue,
    key: string,
    context: EvaluationContext
): AbstractValue | undefined {
    const store = storeOf(target, context);
    if (store === undefined) {
        return undefined;
    }
    const slot = store.ownSlot(key);
    return slot === undefined ? evaluated(undefined) : descriptorRecord(slot, context);
}
