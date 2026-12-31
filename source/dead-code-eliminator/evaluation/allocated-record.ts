import { constant } from 'remeda';
import {
    objectOfResult,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type CollectionEntries,
    type CollectionKind,
    type Allocation,
    type ObjectPrototype,
    type PropertySlot,
    type SlotEntries
} from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import { isArrayIndexKey } from './array-index-key.ts';

type RecordState = {
    readonly allocation: Allocation;
    readonly prototype: ObjectPrototype;
    readonly collection: CollectionKind | undefined;
};

function orderedEntries(slots: ReadonlyMap<string, PropertySlot>): SlotEntries {
    const entries = Array.from(slots);
    const indexes = entries
        .filter(function isIndexEntry([ key ]) {
            return isArrayIndexKey(key);
        })
        .toSorted(function ([ left ], [ right ]) {
            return Number(left) - Number(right);
        });
    const named = entries.filter(function isNamedEntry([ key ]) {
        return !isArrayIndexKey(key);
    });
    return [ ...indexes, ...named ];
}

const installedPrototypes = new WeakSet<AllocatedRecord>();

export function wasInstalledAsPrototype(record: AllocatedRecord): boolean {
    return installedPrototypes.has(record);
}

function notePrototypeInstallation(owner: ObjectPrototype, key: string, slot: PropertySlot): void {
    const installed = slot.value === undefined ? undefined : objectOfResult(slot.value);
    if (key === 'prototype' && installed !== undefined && owner === 'function') {
        installedPrototypes.add(installed);
    }
}

function createSlotRecord(
    state: RecordState,
    initial: SlotEntries,
    initialEntries: CollectionEntries
): AllocatedRecord {
    const slots = new Map(initial);
    const entries = new Map(initialEntries);
    return {
        allocation: state.allocation,
        prototype: state.prototype,
        mutable: true,
        collection: state.collection,
        ownSlot(key) {
            return slots.get(key);
        },
        ownEntries() {
            return orderedEntries(slots);
        },
        defineSlot(key, slot) {
            notePrototypeInstallation(state.prototype, key, slot);
            slots.set(key, slot);
            return true;
        },
        entry(key) {
            return entries.get(key);
        },
        defineEntry(key, value) {
            if (state.collection === undefined) {
                return false;
            }
            entries.set(key, value);
            return true;
        },
        collectionEntries() {
            return Array.from(entries);
        },
        copy() {
            return createSlotRecord(state, Array.from(slots), Array.from(entries));
        }
    };
}

export function createOrdinaryRecord(allocation: Allocation, prototype: ObjectPrototype): AllocatedRecord {
    return createSlotRecord({ allocation, prototype, collection: undefined }, [], []);
}

export function createCollectionRecord(allocation: Allocation, collection: CollectionKind): AllocatedRecord {
    return createSlotRecord({ allocation, prototype: collection, collection }, [], []);
}

export function createFixedRecord(
    ownSlot: AllocatedRecord['ownSlot'],
    ownEntries: AllocatedRecord['ownEntries']
): AllocatedRecord {
    const record: AllocatedRecord = {
        allocation: {},
        prototype: null,
        mutable: false,
        ownSlot,
        ownEntries,
        defineSlot: constant(false),
        collection: undefined,
        entry: constant(undefined),
        defineEntry: constant(false),
        collectionEntries: constant([]),
        copy() {
            return record;
        }
    };
    return record;
}

function arrayLengthSlot(length: number): PropertySlot {
    return { ...dataSlot(evaluated(length)), enumerable: false, configurable: false };
}

function createGrowableArray(allocation: Allocation, elements: SlotEntries, initialLength: number): AllocatedRecord {
    const slots = new Map(elements);
    let length = initialLength;
    return {
        allocation,
        prototype: 'array',
        mutable: true,
        collection: undefined,
        ownSlot(key) {
            return key === 'length' ? arrayLengthSlot(length) : slots.get(key);
        },
        ownEntries() {
            return [ ...orderedEntries(slots), [ 'length', arrayLengthSlot(length) ] ];
        },
        defineSlot(key, slot) {
            if (!isArrayIndexKey(key)) {
                return false;
            }
            slots.set(key, slot);
            length = Math.max(length, Number(key) + 1);
            return true;
        },
        entry: constant(undefined),
        defineEntry: constant(false),
        collectionEntries: constant([]),
        copy() {
            return createGrowableArray(allocation, Array.from(slots), length);
        }
    };
}

export function createArrayRecord(
    allocation: Allocation,
    entries: readonly (AbstractValue | 'hole')[]
): AllocatedRecord {
    const elements = Array.from(entries.entries()).flatMap(function ([ index, entry ]) {
        return entry === 'hole' ? [] : [ [ String(index), dataSlot(entry) ] as const ];
    });
    return createGrowableArray(allocation, elements, entries.length);
}
