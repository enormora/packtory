import { match, P } from 'ts-pattern';
import {
    isClassResult,
    isClosureResult,
    isPrimitiveResult,
    isRecordResult,
    mapAlternatives,
    type AbstractValue,
    type Allocation,
    type AllocatedRecord,
    type BindingCell,
    type ClassValue,
    type Closure,
    type EntryKey,
    type LocalScope,
    type PropertySlot
} from './abstract-value.ts';
import { createLocalScope, readOnlyBinding, writableBinding } from './evaluation-context.ts';
import { createArrayRecord, createCollectionRecord, createOrdinaryRecord } from './object-model.ts';

export type ValueIdentity =
    { readonly kind: 'cell'; readonly identity: BindingCell; } |
    { readonly kind: 'class'; readonly identity: ClassValue; } |
    { readonly kind: 'closure'; readonly identity: Closure; } |
    { readonly kind: 'record'; readonly identity: AllocatedRecord; } |
    { readonly kind: 'scope'; readonly identity: LocalScope; };

export type IdentityCorrespondence = readonly [original: ValueIdentity, clone: ValueIdentity];

export type ValueCloning = {
    readonly value: (value: AbstractValue) => AbstractValue;
    readonly slot: (slot: PropertySlot) => PropertySlot;
    readonly key: (key: EntryKey) => EntryKey;
    readonly record: (record: AllocatedRecord) => AllocatedRecord;
    readonly identity: (identity: ValueIdentity) => ValueIdentity;
};

type Identities<Identity> = {
    readonly mapped: (identity: Identity, create: () => Identity) => Identity;
    readonly seed: (identity: Identity, clone: Identity) => void;
};

type Cloning = {
    readonly from: Allocation;
    readonly to: Allocation;
    readonly records: Identities<AllocatedRecord>;
    readonly closures: Identities<Closure>;
    readonly classes: Identities<ClassValue>;
    readonly scopes: Identities<LocalScope>;
    readonly cells: Identities<BindingCell>;
    readonly defer: (fill: () => void) => void;
    readonly cloneValue: (value: AbstractValue) => AbstractValue;
    readonly cloneRecord: (record: AllocatedRecord) => AllocatedRecord;
};

type KindPattern<Kind extends ValueIdentity['kind']> = { readonly kind: Kind; };

function kindOf<Kind extends ValueIdentity['kind']>(kind: Kind): KindPattern<Kind> {
    return { kind };
}

function createIdentities<Identity>(): Identities<Identity> {
    const clones = new Map<Identity, Identity>();
    return {
        mapped(identity, create) {
            const known = clones.get(identity) ?? create();
            clones.set(identity, known);
            return known;
        },
        seed(identity, clone) {
            clones.set(identity, clone);
        }
    };
}

export function isRecordKey(key: EntryKey): key is AllocatedRecord {
    return typeof key === 'object' && key !== null;
}

function clonedOptionalValue(value: AbstractValue | undefined, cloning: Cloning): AbstractValue | undefined {
    return value === undefined ? undefined : cloning.cloneValue(value);
}

function clonedSlot(slot: PropertySlot, cloning: Cloning): PropertySlot {
    if (slot.kind === 'data') {
        return { ...slot, value: cloning.cloneValue(slot.value) };
    }
    return {
        ...slot,
        getter: clonedOptionalValue(slot.getter, cloning),
        setter: clonedOptionalValue(slot.setter, cloning)
    };
}

function holes(length: AbstractValue | undefined): readonly 'hole'[] {
    const count = length !== undefined && isPrimitiveResult(length) ? Number(length.value) : 0;
    return Array.from({ length: count }, function () {
        return 'hole' as const;
    });
}

function fillRecord(record: AllocatedRecord, clone: AllocatedRecord, cloning: Cloning): void {
    const entries = record.ownEntries() ?? [];
    for (const [ key, slot ] of entries) {
        clone.defineSlot(key, clonedSlot(slot, cloning));
    }
    for (const [ key, value ] of record.collectionEntries()) {
        const clonedEntryKey = isRecordKey(key) ? cloning.cloneRecord(key) : key;
        clone.defineEntry(clonedEntryKey, clonedOptionalValue(value, cloning));
    }
}

function emptyOrdinaryRecord(record: AllocatedRecord, cloning: Cloning): AllocatedRecord {
    const prototype = match(record.prototype)
        .with(P.union(P.string, null), function (terminal) {
            return terminal;
        })
        .otherwise(cloning.cloneRecord);
    return createOrdinaryRecord(cloning.to, prototype);
}

function emptyRecord(record: AllocatedRecord, cloning: Cloning): AllocatedRecord {
    if (record.collection !== undefined) {
        return createCollectionRecord(cloning.to, record.collection);
    }
    return record.prototype === 'array'
        ? createArrayRecord(cloning.to, holes(record.ownSlot('length')?.value))
        : emptyOrdinaryRecord(record, cloning);
}

function clonedRecord(record: AllocatedRecord, cloning: Cloning): AllocatedRecord {
    if (record.allocation !== cloning.from) {
        return record;
    }
    return cloning.records.mapped(record, function () {
        const clone = emptyRecord(record, cloning);
        cloning.defer(function () {
            fillRecord(record, clone, cloning);
        });
        return clone;
    });
}

function clonedCell(cell: BindingCell, cloning: Cloning): BindingCell {
    if (cell.allocation !== cloning.from) {
        return cell;
    }
    const createCell = cell.writable ? writableBinding : readOnlyBinding;
    return cloning.cells.mapped(cell, function () {
        return createCell(cloning.cloneValue(cell.value), cloning.to);
    });
}

function scopeHoldsAllocation(scope: LocalScope, allocation: Allocation): boolean {
    return scope.bindings().some(function ([ , cell ]) {
        return cell.allocation === allocation;
    });
}

function clonedScope(scope: LocalScope, cloning: Cloning): LocalScope {
    if (!scopeHoldsAllocation(scope, cloning.from)) {
        return scope;
    }
    return cloning.scopes.mapped(scope, function () {
        const clone = createLocalScope(new Map());
        cloning.defer(function () {
            for (const [ declaration, cell ] of scope.bindings()) {
                clone.set(declaration, clonedCell(cell, cloning));
            }
        });
        return clone;
    });
}

function clonedClosure(closure: Closure, cloning: Cloning): Closure {
    if (closure.object.allocation !== cloning.from) {
        return closure;
    }
    return cloning.closures.mapped(closure, function () {
        const { bound } = closure;
        return {
            closure: closure.closure,
            scope: clonedScope(closure.scope, cloning),
            lexicalThis: clonedOptionalValue(closure.lexicalThis, cloning),
            object: clonedRecord(closure.object, cloning),
            bound: bound === undefined
                ? undefined
                : { thisValue: cloning.cloneValue(bound.thisValue), values: bound.values.map(cloning.cloneValue) }
        };
    });
}

function clonedClass(classValue: ClassValue, cloning: Cloning): ClassValue {
    if (classValue.object.allocation !== cloning.from) {
        return classValue;
    }
    return cloning.classes.mapped(classValue, function () {
        return {
            ...classValue,
            scope: clonedScope(classValue.scope, cloning),
            parent: clonedOptionalValue(classValue.parent, cloning),
            object: clonedRecord(classValue.object, cloning)
        };
    });
}

function clonedSingleValue(value: AbstractValue, cloning: Cloning): AbstractValue {
    if (isRecordResult(value)) {
        return { value: clonedRecord(value.value, cloning) };
    }
    if (isClosureResult(value)) {
        return { value: clonedClosure(value.value, cloning) };
    }
    return isClassResult(value) ? { value: clonedClass(value.value, cloning) } : value;
}

function clonedIdentity(identity: ValueIdentity, cloning: Cloning): ValueIdentity {
    return match(identity)
        .with(kindOf('cell'), function ({ identity: cell }) {
            return { kind: 'cell' as const, identity: clonedCell(cell, cloning) };
        })
        .with(kindOf('class'), function ({ identity: classValue }) {
            return { kind: 'class' as const, identity: clonedClass(classValue, cloning) };
        })
        .with(kindOf('closure'), function ({ identity: closure }) {
            return { kind: 'closure' as const, identity: clonedClosure(closure, cloning) };
        })
        .with(kindOf('record'), function ({ identity: record }) {
            return { kind: 'record' as const, identity: clonedRecord(record, cloning) };
        })
        .with(kindOf('scope'), function ({ identity: scope }) {
            return { kind: 'scope' as const, identity: clonedScope(scope, cloning) };
        })
        .exhaustive();
}

function seedIdentity(correspondence: IdentityCorrespondence, cloning: Cloning): void {
    match(correspondence)
        .with([ kindOf('cell'), kindOf('cell') ], function ([ original, clone ]) {
            cloning.cells.seed(original.identity, clone.identity);
        })
        .with([ kindOf('class'), kindOf('class') ], function ([ original, clone ]) {
            cloning.classes.seed(original.identity, clone.identity);
        })
        .with([ kindOf('closure'), kindOf('closure') ], function ([ original, clone ]) {
            cloning.closures.seed(original.identity, clone.identity);
        })
        .with([ kindOf('record'), kindOf('record') ], function ([ original, clone ]) {
            cloning.records.seed(original.identity, clone.identity);
        })
        .with([ kindOf('scope'), kindOf('scope') ], function ([ original, clone ]) {
            cloning.scopes.seed(original.identity, clone.identity);
        })
        .otherwise(function ([ original, clone ]) {
            throw new Error(`Cannot map a ${original.kind} to a ${clone.kind}`);
        });
}

export function createValueCloning(
    from: Allocation,
    to: Allocation,
    correspondences: readonly IdentityCorrespondence[]
): ValueCloning {
    const pending: (() => void)[] = [];
    const cloning: Cloning = {
        from,
        to,
        records: createIdentities(),
        closures: createIdentities(),
        classes: createIdentities(),
        scopes: createIdentities(),
        cells: createIdentities(),
        defer(fill) {
            pending.push(fill);
        },
        cloneValue(value) {
            return mapAlternatives(value, function (alternative) {
                return clonedSingleValue(alternative, cloning);
            });
        },
        cloneRecord(record) {
            return clonedRecord(record, cloning);
        }
    };
    for (const correspondence of correspondences) {
        seedIdentity(correspondence, cloning);
    }
    function settled<Clone>(clone: Clone): Clone {
        for (const fill of pending) {
            fill();
        }
        pending.length = 0;
        return clone;
    }
    return {
        value(value) {
            return settled(cloning.cloneValue(value));
        },
        slot(slot) {
            return settled(clonedSlot(slot, cloning));
        },
        key(key) {
            return settled(isRecordKey(key) ? clonedRecord(key, cloning) : key);
        },
        record(record) {
            return settled(clonedRecord(record, cloning));
        },
        identity(identity) {
            return settled(clonedIdentity(identity, cloning));
        }
    };
}
