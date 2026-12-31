import type { Node as TypeScriptMorphNode } from 'ts-morph';
import { isIntrinsicResult, objectOfResult, type AbstractValue, type AllocatedRecord } from './abstract-value.ts';
import type { EvaluationContext, PropertyAccess } from './evaluation-context.ts';
import { intrinsicHasMember } from './intrinsic-names.ts';
import { slotStore } from './slot-store.ts';
import { prototypeChain, terminalPrototypeOf } from './prototype-chain.ts';
import { terminalRead } from './built-in-prototype-read.ts';

function terminalPresence(record: AllocatedRecord, access: PropertyAccess): boolean | undefined {
    const value = terminalRead(terminalPrototypeOf(record), access);
    if (value === undefined) {
        return undefined;
    }
    return value.value !== undefined;
}

function recordPresence(record: AllocatedRecord, access: PropertyAccess): boolean | undefined {
    for (const current of prototypeChain(record)) {
        const store = slotStore(current, access.context);
        if (store === undefined) {
            return undefined;
        }
        if (store.hasOwnSlot(access.key)) {
            return true;
        }
    }
    return terminalPresence(record, access);
}

export function propertyPresence(
    receiver: AbstractValue,
    key: string,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): boolean | 'unknown' | undefined {
    if (isIntrinsicResult(receiver)) {
        return intrinsicHasMember(receiver.value.intrinsic, key) ? true : 'unknown';
    }
    const object = objectOfResult(receiver);
    return object === undefined ? undefined : recordPresence(object, { key, receiver, site, context }) ?? 'unknown';
}
