import { opaqueResult, type AbstractValue, type AllocatedRecord, type PropertySlot } from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import { slotStore } from './slot-store.ts';
import { prototypeChain, terminalPrototypeOf } from './prototype-chain.ts';
import { terminalRead } from './built-in-prototype-read.ts';
import type { PropertyAccess } from './evaluation-context.ts';

type OwnRead = AbstractValue | 'inherit' | 'unknown';

export function invokeAccessor(
    accessor: AbstractValue,
    values: readonly AbstractValue[],
    access: PropertyAccess
): AbstractValue | undefined {
    return access.context.apply(
        { callee: accessor, thisValue: access.receiver, values, site: access.site },
        access.context
    );
}

function slotValue(slot: PropertySlot, access: PropertyAccess): AbstractValue | undefined {
    if (slot.kind === 'data') {
        return slot.value;
    }
    return slot.getter === undefined ? evaluated(undefined) : invokeAccessor(slot.getter, [], access);
}

function preexistingSlotValue(slot: PropertySlot, access: PropertyAccess): AbstractValue | undefined {
    if (slot.configurable) {
        return undefined;
    }
    return slot.writable ? opaqueResult('value') : slotValue(slot, access);
}

function preexistingRead(record: AllocatedRecord, access: PropertyAccess): OwnRead {
    const slot = record.ownSlot(access.key);
    return slot === undefined ? 'unknown' : preexistingSlotValue(slot, access) ?? 'unknown';
}

function ownRead(record: AllocatedRecord, access: PropertyAccess): OwnRead {
    const store = slotStore(record, access.context);
    if (store === undefined) {
        return preexistingRead(record, access);
    }
    const slot = store.ownSlot(access.key);
    return slot === undefined ? 'inherit' : slotValue(slot, access) ?? 'unknown';
}

export function readChain(record: AllocatedRecord, access: PropertyAccess): AbstractValue | undefined {
    for (const current of prototypeChain(record)) {
        const read = ownRead(current, access);
        if (read === 'unknown') {
            return undefined;
        }
        if (read !== 'inherit') {
            return read;
        }
    }
    return terminalRead(terminalPrototypeOf(record), access);
}
