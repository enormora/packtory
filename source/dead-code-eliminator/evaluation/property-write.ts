import {
    dataSlot,
    type AbstractValue,
    type AccessorSlot,
    type AllocatedRecord,
    type ObjectPrototype,
    type PropertySlot
} from './abstract-value.ts';
import { slotStore, type SlotStore } from './slot-store.ts';
import { prototypeChain } from './prototype-chain.ts';
import { invokeAccessor } from './property-read.ts';
import type { PropertyAccess } from './evaluation-context.ts';

function inheritedSlot(prototype: ObjectPrototype, access: PropertyAccess): PropertySlot | 'absent' | undefined {
    for (const current of prototypeChain(prototype)) {
        const store = slotStore(current, access.context);
        if (store === undefined) {
            return undefined;
        }
        const slot = store.ownSlot(access.key);
        if (slot !== undefined) {
            return slot;
        }
    }
    return 'absent';
}

function writeThroughSetter(slot: AccessorSlot, value: AbstractValue, access: PropertyAccess): boolean {
    return slot.setter !== undefined && invokeAccessor(slot.setter, [ value ], access) !== undefined;
}

function writeOwnSlot(
    record: SlotStore,
    slot: PropertySlot,
    value: AbstractValue,
    access: PropertyAccess
): boolean {
    return slot.kind === 'data'
        ? slot.writable && record.defineSlot(access.key, { ...slot, value })
        : writeThroughSetter(slot, value, access);
}

function writeNewSlot(
    record: SlotStore,
    prototype: ObjectPrototype,
    value: AbstractValue,
    access: PropertyAccess
): boolean {
    const inherited = inheritedSlot(prototype, access);
    if (inherited === undefined) {
        return false;
    }
    if (inherited === 'absent') {
        return record.defineSlot(access.key, dataSlot(value));
    }
    if (inherited.kind === 'accessor') {
        return writeThroughSetter(inherited, value, access);
    }
    return inherited.writable && record.defineSlot(access.key, dataSlot(value));
}

export function writeRecordProperty(record: AllocatedRecord, value: AbstractValue, access: PropertyAccess): boolean {
    const store = slotStore(record, access.context);
    if (store === undefined) {
        return false;
    }
    const own = store.ownSlot(access.key);
    return own === undefined
        ? writeNewSlot(store, record.prototype, value, access)
        : writeOwnSlot(store, own, value, access);
}
