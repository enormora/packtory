import { constant } from 'remeda';
import { match } from 'ts-pattern';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import {
    isIntrinsicResult,
    isPrimitiveResult,
    objectOfResult,
    opaqueResult,
    type AbstractValue,
    type AccessorSlot,
    type AllocatedRecord,
    type CollectionKind,
    type Allocation,
    type DataSlot,
    type EvaluationReference,
    type ObjectPrototype,
    type PropertySlot,
    type SlotEntries
} from './abstract-value.ts';
import { trustsAllocation, type EvaluationContext } from './evaluation-context.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { evaluated } from './primitive-value.ts';
import { globalMemberValue } from './global-object.ts';
import { intrinsicHasMember, intrinsicMemberValue, intrinsicPrototypeMember } from './intrinsic-value.ts';

type PropertyAccess = {
    readonly key: string;
    readonly receiver: AbstractValue;
    readonly site: TypeScriptMorphNode;
    readonly context: EvaluationContext;
};

type OwnRead = AbstractValue | 'inherit' | 'unknown';

export type TerminalPrototype = Exclude<ObjectPrototype, AllocatedRecord>;

const maximumArrayIndex = 4_294_967_294;

function functionPrototypeMembers(): ReadonlySet<string> {
    return new Set([ 'apply', 'arguments', 'bind', 'call', 'caller' ]);
}

function collectionPrototypeMembers(collection: CollectionKind): ReadonlySet<string> {
    const weak = [ 'delete', 'has' ];
    const members: Readonly<Record<CollectionKind, readonly string[]>> = {
        WeakSet: [ ...weak, 'add' ],
        WeakMap: [ ...weak, 'get', 'set' ],
        Set: [ ...weak, 'add', 'clear', 'entries', 'forEach', 'keys', 'size', 'values', '@@iterator' ],
        Map: [ ...weak, 'clear', 'entries', 'forEach', 'get', 'keys', 'set', 'size', 'values', '@@iterator' ]
    };
    return new Set(members[collection]);
}

function objectPrototypeMembers(): ReadonlySet<string> {
    return new Set([
        '__defineGetter__',
        '__defineSetter__',
        '__lookupGetter__',
        '__lookupSetter__',
        '__proto__',
        'constructor',
        'hasOwnProperty',
        'isPrototypeOf',
        'propertyIsEnumerable',
        'toLocaleString',
        'toString',
        'valueOf'
    ]);
}

function isArrayIndexKey(key: string): boolean {
    return /^(?:0|[1-9]\d*)$/u.test(key) && Number(key) <= maximumArrayIndex;
}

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

export function accessorSlot(getter: AbstractValue | undefined, setter: AbstractValue | undefined): AccessorSlot {
    return {
        kind: 'accessor',
        value: undefined,
        getter,
        setter,
        writable: false,
        enumerable: true,
        configurable: true
    };
}

export function dataSlot(value: AbstractValue): DataSlot {
    return {
        kind: 'data',
        value,
        getter: undefined,
        setter: undefined,
        writable: true,
        enumerable: true,
        configurable: true
    };
}

type RecordState = {
    readonly allocation: Allocation;
    readonly prototype: ObjectPrototype;
    readonly collection: CollectionKind | undefined;
};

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
    initialEntries: readonly (readonly [unknown, AbstractValue | undefined])[]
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
        copy() {
            return record;
        }
    };
    return record;
}

function intrinsicRead(
    owners: readonly string[],
    inheritsMember: boolean,
    access: PropertyAccess
): AbstractValue | undefined {
    const integrity = intrinsicIntegrityOf(access.site.getSourceFile());
    const intact = owners.every(function (owner) {
        return integrity.isIntact([ owner, 'prototype', access.key ]);
    });
    if (!intact) {
        return undefined;
    }
    return inheritsMember ? intrinsicPrototypeMember(owners, access.key) : evaluated(undefined);
}

function terminalRead(prototype: TerminalPrototype, access: PropertyAccess): AbstractValue | undefined {
    const inheritsObjectMember = objectPrototypeMembers().has(access.key);
    return match(prototype)
        .with(null, function () {
            return evaluated(undefined);
        })
        .with('object', function () {
            return intrinsicRead([ 'Object' ], inheritsObjectMember, access);
        })
        .with('array', function () {
            return intrinsicRead(
                [ 'Array', 'Object' ],
                inheritsObjectMember || !isArrayIndexKey(access.key),
                access
            );
        })
        .with('function', function () {
            return intrinsicRead(
                [ 'Function', 'Object' ],
                inheritsObjectMember || functionPrototypeMembers().has(access.key),
                access
            );
        })
        .with('global', function () {
            return globalMemberValue(access.key, access.site);
        })
        .with('Map', 'Set', 'WeakMap', 'WeakSet', function (collection) {
            return intrinsicRead(
                [ collection, 'Object' ],
                inheritsObjectMember || collectionPrototypeMembers(collection).has(access.key),
                access
            );
        })
        .with('unknown', constant(undefined))
        .exhaustive();
}

export type SlotStore = Pick<AllocatedRecord, 'defineEntry' | 'defineSlot' | 'entry' | 'ownEntries' | 'ownSlot'> & {
    readonly hasOwnSlot: (key: string) => boolean;
};

function isFresh(record: AllocatedRecord, context: EvaluationContext): boolean {
    return record.allocation === context.allocation;
}

function journalStore(record: AllocatedRecord, context: EvaluationContext): SlotStore {
    return {
        ownSlot(key) {
            return context.journal.ownSlot(record, key);
        },
        ownEntries() {
            return context.journal.ownEntries(record);
        },
        defineSlot(key, slot) {
            return context.journal.defineSlot(record, key, slot);
        },
        entry(key) {
            return context.journal.entry(record, key);
        },
        defineEntry(key, value) {
            return context.journal.defineEntry(record, key, value);
        },
        hasOwnSlot(key) {
            return context.journal.hasOwnSlot(record, key);
        }
    };
}

function recordStore(record: AllocatedRecord): SlotStore {
    return {
        ownSlot: record.ownSlot,
        ownEntries: record.ownEntries,
        defineSlot: record.defineSlot,
        entry: record.entry,
        defineEntry: record.defineEntry,
        hasOwnSlot(key) {
            return record.ownSlot(key) !== undefined;
        }
    };
}

export function slotStore(record: AllocatedRecord, context: EvaluationContext): SlotStore | undefined {
    if (isFresh(record, context) || !record.mutable) {
        return recordStore(record);
    }
    return trustsAllocation(record.allocation, context) ? journalStore(record, context) : undefined;
}

export function ownEntriesOf(record: AllocatedRecord, context: EvaluationContext): SlotEntries | undefined {
    return slotStore(record, context)?.ownEntries();
}

function invokeAccessor(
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

export function prototypeChain(prototype: ObjectPrototype): readonly AllocatedRecord[] {
    return prototype === null || typeof prototype === 'string'
        ? []
        : [ prototype, ...prototypeChain(prototype.prototype) ];
}

export function terminalPrototypeOf(prototype: ObjectPrototype): TerminalPrototype {
    return prototype === null || typeof prototype === 'string' ? prototype : terminalPrototypeOf(prototype.prototype);
}

function readChain(record: AllocatedRecord, access: PropertyAccess): AbstractValue | undefined {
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

function writeRecordProperty(record: AllocatedRecord, value: AbstractValue, access: PropertyAccess): boolean {
    const store = slotStore(record, access.context);
    if (store === undefined) {
        return false;
    }
    const own = store.ownSlot(access.key);
    return own === undefined
        ? writeNewSlot(store, record.prototype, value, access)
        : writeOwnSlot(store, own, value, access);
}

export function propertyReference(
    receiver: AbstractValue,
    key: string,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): EvaluationReference | undefined {
    if (isIntrinsicResult(receiver)) {
        const member = intrinsicMemberValue(receiver.value.intrinsic, receiver.value.kind, key, site);
        return member === undefined ? undefined : { value: member };
    }
    const object = objectOfResult(receiver);
    if (object === undefined) {
        return undefined;
    }
    const access: PropertyAccess = { key, receiver, site, context };
    const value = readChain(object, access);
    return value === undefined ? undefined : {
        value,
        assign(next) {
            return writeRecordProperty(object, next, access) ? next : undefined;
        }
    };
}

export function readProperty(
    receiver: AbstractValue,
    key: string,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): AbstractValue | undefined {
    return propertyReference(receiver, key, site, context)?.value;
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

export function arrayLengthOf(store: SlotStore): number | undefined {
    const length = store.ownSlot('length')?.value;
    return length !== undefined && isPrimitiveResult(length) ? Number(length.value) : undefined;
}

export function knownArrayLength(array: AbstractValue, context: EvaluationContext): number | undefined {
    const record = objectOfResult(array);
    const store = record === undefined ? undefined : slotStore(record, context);
    const length = store === undefined ? undefined : arrayLengthOf(store);
    return record?.prototype === 'array' ? length : undefined;
}
