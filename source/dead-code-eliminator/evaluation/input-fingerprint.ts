import { match, P } from 'ts-pattern';
import {
    isClassResult,
    isClosureResult,
    isIntrinsicResult,
    isPrimitiveResult,
    isRecordResult,
    isRecordKey,
    type AbstractValue,
    type Allocation,
    type AllocatedRecord,
    type BindingCell,
    type ClassValue,
    type Closure,
    type LocalScope,
    type PropertySlot
} from './abstract-value.ts';
import type { PrimitiveValue } from './primitive-value.ts';
import type { ValueIdentity } from './value-identity.ts';
import { alternativesOf } from './value-alternatives.ts';

export type InputFingerprint = { readonly key: string; readonly identities: readonly ValueIdentity[]; };

type Fingerprinting = {
    readonly fresh: Allocation;
    readonly number: IdentityNumbering;
    readonly add: (token: string) => void;
    readonly visit: (identity: ValueIdentity) => boolean;
    readonly addValue: (value: AbstractValue | undefined) => void;
    readonly addRecord: (record: AllocatedRecord) => void;
};

const maximumIdentities = 256;

export type IdentityNumbering = (identity: WeakKey) => number;

export function createIdentityNumbering(): IdentityNumbering {
    const numbers = new WeakMap<WeakKey, number>();
    const count = { next: 0 };
    return function (identity) {
        const known = numbers.get(identity) ?? count.next;
        numbers.set(identity, known);
        count.next = Math.max(count.next, known + 1);
        return known;
    };
}

function primitiveToken(value: PrimitiveValue): string {
    return Object.is(value, -0) ? 'number:-0' : `${typeof value}:${String(value)}`;
}

function addSlot(slot: PropertySlot, fingerprinting: Fingerprinting): void {
    fingerprinting.add(`${slot.kind}:${slot.writable}:${slot.enumerable}:${slot.configurable}`);
    fingerprinting.addValue(slot.value);
    fingerprinting.addValue(slot.getter);
    fingerprinting.addValue(slot.setter);
}

function addCollectionEntries(record: AllocatedRecord, fingerprinting: Fingerprinting): void {
    for (const [ key, value ] of record.collectionEntries()) {
        if (isRecordKey(key)) {
            fingerprinting.addRecord(key);
        } else {
            fingerprinting.add(`key:${primitiveToken(key)}`);
        }
        fingerprinting.addValue(value);
    }
}

function addRecordContents(record: AllocatedRecord, fingerprinting: Fingerprinting): void {
    const { prototype } = record;
    if (prototype === null || typeof prototype === 'string') {
        fingerprinting.add(`prototype:${String(prototype)}`);
    } else {
        fingerprinting.addRecord(prototype);
    }
    const entries = record.ownEntries() ?? [];
    for (const [ key, slot ] of entries) {
        fingerprinting.add(`slot:${key}`);
        addSlot(slot, fingerprinting);
    }
    addCollectionEntries(record, fingerprinting);
}

function addRecord(record: AllocatedRecord, fingerprinting: Fingerprinting): void {
    if (record.allocation !== fingerprinting.fresh) {
        fingerprinting.add(`=${fingerprinting.number(record)}`);
    } else if (fingerprinting.visit({ kind: 'record', identity: record })) {
        addRecordContents(record, fingerprinting);
    }
}

function addCell(cell: BindingCell, fingerprinting: Fingerprinting): void {
    if (cell.allocation !== fingerprinting.fresh) {
        fingerprinting.add(`=${fingerprinting.number(cell)}`);
    } else if (fingerprinting.visit({ kind: 'cell', identity: cell })) {
        fingerprinting.add(`cell:${cell.writable}`);
        fingerprinting.addValue(cell.value);
    }
}

function addScope(scope: LocalScope, fingerprinting: Fingerprinting): void {
    if (fingerprinting.visit({ kind: 'scope', identity: scope })) {
        for (const [ declaration, cell ] of scope.bindings()) {
            fingerprinting.add(`binding:${fingerprinting.number(declaration)}`);
            addCell(cell, fingerprinting);
        }
    }
}

function addClosureContents(closure: Closure, fingerprinting: Fingerprinting): void {
    const { bound } = closure;
    fingerprinting.add(`closure:${fingerprinting.number(closure.closure)}`);
    addScope(closure.scope, fingerprinting);
    fingerprinting.addValue(closure.lexicalThis);
    addRecord(closure.object, fingerprinting);
    if (bound !== undefined) {
        fingerprinting.addValue(bound.thisValue);
        for (const value of bound.values) {
            fingerprinting.addValue(value);
        }
    }
}

function addClosure(closure: Closure, fingerprinting: Fingerprinting): void {
    if (closure.object.allocation !== fingerprinting.fresh) {
        fingerprinting.add(`=${fingerprinting.number(closure)}`);
    } else if (fingerprinting.visit({ kind: 'closure', identity: closure })) {
        addClosureContents(closure, fingerprinting);
    }
}

function addClass(classValue: ClassValue, fingerprinting: Fingerprinting): void {
    if (classValue.object.allocation !== fingerprinting.fresh) {
        fingerprinting.add(`=${fingerprinting.number(classValue)}`);
    } else if (fingerprinting.visit({ kind: 'class', identity: classValue })) {
        fingerprinting.add(`class:${fingerprinting.number(classValue.classNode)}`);
        addScope(classValue.scope, fingerprinting);
        fingerprinting.addValue(classValue.parent);
        addRecord(classValue.object, fingerprinting);
    }
}

function addSingleValue(value: AbstractValue, fingerprinting: Fingerprinting): void {
    match(value)
        .when(isPrimitiveResult, function (primitive) {
            fingerprinting.add(primitiveToken(primitive.value));
        })
        .when(isRecordResult, function (record) {
            addRecord(record.value, fingerprinting);
        })
        .when(isClosureResult, function (closure) {
            addClosure(closure.value, fingerprinting);
        })
        .when(isClassResult, function (classResult) {
            addClass(classResult.value, fingerprinting);
        })
        .when(isIntrinsicResult, function (intrinsic) {
            fingerprinting.add(`intrinsic:${intrinsic.value.kind}:${intrinsic.value.intrinsic}`);
        })
        .with({ value: P.symbol }, function (symbol) {
            fingerprinting.add(`symbol:${fingerprinting.number(symbol.value)}`);
        })
        .otherwise(function (opaque) {
            fingerprinting.add(`opaque:${JSON.stringify(opaque.value)}`);
        });
}

type FingerprintCollection = Fingerprinting & { readonly fingerprint: () => InputFingerprint | undefined; };

function createFingerprinting(fresh: Allocation, number: IdentityNumbering): FingerprintCollection {
    const tokens: string[] = [];
    const identities: ValueIdentity[] = [];
    const visited = new Map<ValueIdentity['identity'], number>();
    function remember(identity: ValueIdentity): void {
        visited.set(identity.identity, identities.length);
        identities.push(identity);
        tokens.push('visit');
    }
    const fingerprinting: FingerprintCollection = {
        fresh,
        number,
        add(token) {
            tokens.push(token);
        },
        visit(identity) {
            const known = visited.get(identity.identity);
            if (known !== undefined) {
                tokens.push(`#${known}`);
                return false;
            }
            remember(identity);
            return true;
        },
        addValue(value) {
            if (value === undefined) {
                tokens.push('absent');
                return;
            }
            const alternatives = alternativesOf(value);
            tokens.push(`values:${alternatives.length}`);
            for (const alternative of alternatives) {
                addSingleValue(alternative, fingerprinting);
            }
        },
        addRecord(record) {
            addRecord(record, fingerprinting);
        },
        fingerprint() {
            return identities.length > maximumIdentities ? undefined : { key: tokens.join('\0'), identities };
        }
    };
    return fingerprinting;
}

export function fingerprintInputs(
    values: readonly (AbstractValue | undefined)[],
    fresh: Allocation,
    number: IdentityNumbering
): InputFingerprint | undefined {
    const fingerprinting = createFingerprinting(fresh, number);
    for (const value of values) {
        fingerprinting.addValue(value);
    }
    return fingerprinting.fingerprint();
}
