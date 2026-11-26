import { constant } from 'remeda';
import { match } from 'ts-pattern';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import {
    objectOfResult,
    opaqueResult,
    type AbstractValue,
    type AccessorSlot,
    type AllocatedRecord,
    type DataSlot,
    type GuardedEvaluationReference,
    type ObjectPrototype,
    type PropertySlot
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { evaluated } from './primitive-value.ts';

type PropertyAccess = {
    readonly key: string;
    readonly receiver: AbstractValue;
    readonly site: TypeScriptMorphNode;
    readonly context: EvaluationContext;
};

type OwnRead = AbstractValue | 'inherit' | 'unknown';

type TerminalPrototype = Exclude<ObjectPrototype, AllocatedRecord>;

const maximumArrayIndex = 4_294_967_294;

function functionPrototypeMembers(): ReadonlySet<string> {
    return new Set([ 'apply', 'arguments', 'bind', 'call', 'caller' ]);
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

function orderedEntries(slots: ReadonlyMap<string, PropertySlot>): readonly (readonly [string, PropertySlot])[] {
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
    return { kind: 'accessor', getter, setter, writable: false, enumerable: true, configurable: true };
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

function refuseSlot(): boolean {
    return false;
}

export function createOrdinaryRecord(
    allocation: Readonly<Record<string, unknown>>,
    prototype: ObjectPrototype
): AllocatedRecord {
    const slots = new Map<string, PropertySlot>();
    return {
        allocation,
        prototype,
        mutable: true,
        ownSlot(key) {
            return slots.get(key);
        },
        ownEntries() {
            return orderedEntries(slots);
        },
        defineSlot(key, slot) {
            slots.set(key, slot);
            return true;
        }
    };
}

export function createFixedRecord(
    ownSlot: AllocatedRecord['ownSlot'],
    ownEntries: AllocatedRecord['ownEntries']
): AllocatedRecord {
    return { allocation: {}, prototype: null, mutable: false, ownSlot, ownEntries, defineSlot: refuseSlot };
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
    return intact && !inheritsMember ? evaluated(undefined) : undefined;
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
                [ 'Object', 'Array' ],
                inheritsObjectMember || !isArrayIndexKey(access.key),
                access
            );
        })
        .with('function', function () {
            return intrinsicRead(
                [ 'Object', 'Function' ],
                inheritsObjectMember || functionPrototypeMembers().has(access.key),
                access
            );
        })
        .with('unknown', constant(undefined))
        .exhaustive();
}

function isFresh(record: AllocatedRecord, context: EvaluationContext): boolean {
    return record.allocation === context.allocation;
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

function ownRead(record: AllocatedRecord, access: PropertyAccess): OwnRead {
    const slot = record.ownSlot(access.key);
    const fresh = isFresh(record, access.context);
    if (slot === undefined) {
        return !fresh && record.mutable ? 'unknown' : 'inherit';
    }
    return (fresh ? slotValue(slot, access) : preexistingSlotValue(slot, access)) ?? 'unknown';
}

function prototypeChain(prototype: ObjectPrototype): readonly AllocatedRecord[] {
    return prototype === null || typeof prototype === 'string'
        ? []
        : [ prototype, ...prototypeChain(prototype.prototype) ];
}

function terminalPrototype(prototype: ObjectPrototype): TerminalPrototype {
    return prototype === null || typeof prototype === 'string' ? prototype : terminalPrototype(prototype.prototype);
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
    return terminalRead(terminalPrototype(record), access);
}

export function readProperty(
    receiver: AbstractValue,
    key: string,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): AbstractValue | undefined {
    const object = objectOfResult(receiver);
    return object === undefined ? undefined : readChain(object, { key, receiver, site, context });
}

function inheritedSlot(prototype: ObjectPrototype, access: PropertyAccess): PropertySlot | 'absent' | undefined {
    for (const current of prototypeChain(prototype)) {
        if (!isFresh(current, access.context)) {
            return undefined;
        }
        const slot = current.ownSlot(access.key);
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
    record: AllocatedRecord,
    slot: PropertySlot,
    value: AbstractValue,
    access: PropertyAccess
): boolean {
    return slot.kind === 'data'
        ? slot.writable && record.defineSlot(access.key, { ...slot, value })
        : writeThroughSetter(slot, value, access);
}

function writeNewSlot(record: AllocatedRecord, value: AbstractValue, access: PropertyAccess): boolean {
    const inherited = inheritedSlot(record.prototype, access);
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
    if (!isFresh(record, access.context)) {
        return false;
    }
    const own = record.ownSlot(access.key);
    return own === undefined ? writeNewSlot(record, value, access) : writeOwnSlot(record, own, value, access);
}

export function propertyReference(
    receiver: AbstractValue,
    key: string,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): GuardedEvaluationReference | undefined {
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

export function createArrayRecord(
    allocation: Readonly<Record<string, unknown>>,
    entries: readonly (AbstractValue | 'hole')[]
): AllocatedRecord {
    const slots = new Map<string, PropertySlot>([
        [ 'length', { ...dataSlot(evaluated(entries.length)), enumerable: false, configurable: false } ]
    ]);
    for (const [ index, entry ] of entries.entries()) {
        if (entry !== 'hole') {
            slots.set(String(index), dataSlot(entry));
        }
    }
    return {
        allocation,
        prototype: 'array',
        mutable: true,
        ownSlot(key) {
            return slots.get(key);
        },
        ownEntries() {
            return orderedEntries(slots);
        },
        defineSlot(key, slot) {
            if (key === 'length' || !slots.has(key)) {
                return refuseSlot();
            }
            slots.set(key, slot);
            return true;
        }
    };
}
