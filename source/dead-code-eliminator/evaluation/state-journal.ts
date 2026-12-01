import { constant } from 'remeda';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import {
    strictlyEqualResults,
    type AbstractValue,
    type AllocatedRecord,
    type BindingCell,
    type BindingReference,
    type EntryKey,
    type PropertySlot,
    type SlotEntries
} from './abstract-value.ts';
import { createSlotAccessOrder, type SlotAccessOrder } from './slot-access-order.ts';

export type FillGuard = { readonly scope: TypeScriptMorphNode; };

type SlotAddition = { readonly record: AllocatedRecord; readonly key: string; readonly writtenFirst: boolean; };

type EntryAddition = {
    readonly collection: AllocatedRecord;
    readonly key: EntryKey;
    readonly guard: FillGuard | undefined;
};

export type CellChange = { readonly cell: BindingCell; readonly value: AbstractValue; };

type JournalChanges = {
    readonly altersExistingState: boolean;
    readonly cellChanges: readonly CellChange[];
    readonly slotAdditions: readonly SlotAddition[];
    readonly entryAdditions: readonly EntryAddition[];
};

export type StateJournal = {
    readonly acceptsWrites: boolean;
    readonly peekSlot: (record: AllocatedRecord, key: string) => PropertySlot | undefined;
    readonly peekEntries: (record: AllocatedRecord) => SlotEntries | undefined;
    readonly ownSlot: (record: AllocatedRecord, key: string) => PropertySlot | undefined;
    readonly hasOwnSlot: (record: AllocatedRecord, key: string) => boolean;
    readonly ownEntries: (record: AllocatedRecord) => SlotEntries | undefined;
    readonly defineSlot: (record: AllocatedRecord, key: string, slot: PropertySlot) => boolean;
    readonly entry: (record: AllocatedRecord, key: EntryKey) => AbstractValue | undefined;
    readonly defineEntry: (record: AllocatedRecord, key: EntryKey, value: AbstractValue | undefined) => boolean;
    readonly cell: (cell: BindingCell) => BindingReference;
    readonly noteFillGuard: (collection: AllocatedRecord, key: EntryKey, guard: FillGuard | undefined) => void;
    readonly changes: () => JournalChanges;
    readonly isRestored: () => boolean;
    readonly commit: (record: AllocatedRecord) => void;
};

type CellValue = { readonly value: AbstractValue; };

export function valuesAgree(left: AbstractValue | undefined, right: AbstractValue | undefined): boolean {
    return left === right || left !== undefined && right !== undefined && strictlyEqualResults(left, right) === true;
}

function attributesAgree(base: PropertySlot, current: PropertySlot): boolean {
    return base.writable === current.writable && base.enumerable === current.enumerable &&
        base.configurable === current.configurable;
}

export function slotsAgree(base: PropertySlot | undefined, current: PropertySlot): boolean {
    return base !== undefined && attributesAgree(base, current) && valuesAgree(base.value, current.value) &&
        valuesAgree(base.getter, current.getter) && valuesAgree(base.setter, current.setter);
}

type ChangedSlot = { readonly record: AllocatedRecord; readonly key: string; readonly added: boolean; };

type ChangedEntry = { readonly collection: AllocatedRecord; readonly key: EntryKey; readonly added: boolean; };

type JournalWrites = {
    readonly slotWrites: ReadonlyMap<AllocatedRecord, ReadonlyMap<string, PropertySlot>>;
    readonly entryWrites: ReadonlyMap<AllocatedRecord, ReadonlyMap<EntryKey, AbstractValue | undefined>>;
    readonly cells: ReadonlyMap<BindingCell, CellValue>;
    readonly guards: ReadonlyMap<AllocatedRecord, ReadonlyMap<EntryKey, FillGuard | undefined>>;
    readonly order: SlotAccessOrder;
};

function changedSlots(writes: JournalWrites): readonly ChangedSlot[] {
    return Array.from(writes.slotWrites).flatMap(function ([ record, written ]) {
        return Array
            .from(written)
            .filter(function ([ key, slot ]) {
                return !slotsAgree(record.ownSlot(key), slot);
            })
            .map(function ([ key ]) {
                return { record, key, added: record.ownSlot(key) === undefined };
            });
    });
}

function changedEntries(writes: JournalWrites): readonly ChangedEntry[] {
    return Array.from(writes.entryWrites).flatMap(function ([ collection, written ]) {
        return Array
            .from(written)
            .filter(function ([ key, value ]) {
                return !valuesAgree(collection.entry(key), value);
            })
            .map(function ([ key ]) {
                return { collection, key, added: collection.entry(key) === undefined };
            });
    });
}

function isAddition(change: ChangedEntry | ChangedSlot): boolean {
    return change.added;
}

function journalChanges(writes: JournalWrites): JournalChanges {
    const slots = changedSlots(writes);
    const entries = changedEntries(writes);
    const cellChanges = Array
        .from(writes.cells)
        .filter(function ([ cell, current ]) {
            return !valuesAgree(cell.value, current.value);
        })
        .map(function ([ cell, current ]) {
            return { cell, value: current.value };
        });
    return {
        altersExistingState: !slots.every(isAddition) || !entries.every(isAddition),
        cellChanges,
        slotAdditions: slots.filter(isAddition).map(function ({ record, key }) {
            return { record, key, writtenFirst: writes.order.writtenFirst(record, key) };
        }),
        entryAdditions: entries.filter(isAddition).map(function ({ collection, key }) {
            return { collection, key, guard: writes.guards.get(collection)?.get(key) };
        })
    };
}

export function createReadOnlyJournal(journal: StateJournal): StateJournal {
    return {
        acceptsWrites: false,
        peekSlot: journal.peekSlot,
        peekEntries: journal.peekEntries,
        ownSlot: journal.ownSlot,
        hasOwnSlot: journal.hasOwnSlot,
        ownEntries: journal.ownEntries,
        defineSlot: constant(false),
        entry: journal.entry,
        defineEntry: constant(false),
        cell(cell) {
            return { value: journal.cell(cell).value };
        },
        noteFillGuard: constant(undefined),
        changes: journal.changes,
        isRestored: journal.isRestored,
        commit: constant(undefined)
    };
}

type RecordCopies = {
    readonly current: (record: AllocatedRecord) => AllocatedRecord;
    readonly writable: (record: AllocatedRecord) => AllocatedRecord;
    readonly release: (record: AllocatedRecord) => void;
};

function createRecordCopies(): RecordCopies {
    const copies = new Map<AllocatedRecord, AllocatedRecord>();
    function current(record: AllocatedRecord): AllocatedRecord {
        return copies.get(record) ?? record;
    }
    return {
        current,
        writable(record) {
            const copy = current(record) === record ? record.copy() : current(record);
            copies.set(record, copy);
            return copy;
        },
        release(record) {
            copies.delete(record);
        }
    };
}

export function createStateJournal(): StateJournal {
    const copies = createRecordCopies();
    const slotWrites = new Map<AllocatedRecord, Map<string, PropertySlot>>();
    const entryWrites = new Map<AllocatedRecord, Map<EntryKey, AbstractValue | undefined>>();
    const cells = new Map<BindingCell, CellValue>();
    const guards = new Map<AllocatedRecord, Map<EntryKey, FillGuard | undefined>>();
    const order = createSlotAccessOrder();
    function writtenSlots(record: AllocatedRecord): Map<string, PropertySlot> {
        const written = slotWrites.get(record) ?? new Map<string, PropertySlot>();
        slotWrites.set(record, written);
        return written;
    }
    function writtenEntries(record: AllocatedRecord): Map<EntryKey, AbstractValue | undefined> {
        const written = entryWrites.get(record) ?? new Map<EntryKey, AbstractValue | undefined>();
        entryWrites.set(record, written);
        return written;
    }
    return {
        acceptsWrites: true,
        peekSlot(record, key) {
            return copies.current(record).ownSlot(key);
        },
        peekEntries(record) {
            return copies.current(record).ownEntries();
        },
        ownSlot(record, key) {
            order.read(record, key);
            return copies.current(record).ownSlot(key);
        },
        hasOwnSlot(record, key) {
            order.testPresence();
            return copies.current(record).ownSlot(key) !== undefined;
        },
        ownEntries(record) {
            order.enumerate(record);
            return copies.current(record).ownEntries();
        },
        defineSlot(record, key, slot) {
            const defined = copies.writable(record).defineSlot(key, slot);
            if (defined) {
                order.write(record, key, slot.enumerable);
                writtenSlots(record).set(key, slot);
            }
            return defined;
        },
        entry(record, key) {
            return copies.current(record).entry(key);
        },
        defineEntry(record, key, value) {
            const defined = copies.writable(record).defineEntry(key, value);
            if (defined) {
                writtenEntries(record).set(key, value);
            }
            return defined;
        },
        cell(cell) {
            if (!cell.writable) {
                return cell;
            }
            return {
                get value() {
                    return (cells.get(cell) ?? cell).value;
                },
                assign(value) {
                    cells.set(cell, { value });
                    return value;
                }
            };
        },
        commit(record) {
            for (const [ key, slot ] of writtenSlots(record)) {
                record.defineSlot(key, slot);
            }
            for (const [ key, value ] of writtenEntries(record)) {
                record.defineEntry(key, value);
            }
            copies.release(record);
            slotWrites.delete(record);
            entryWrites.delete(record);
        },
        noteFillGuard(collection, key, guard) {
            const noted = guards.get(collection) ?? new Map<EntryKey, FillGuard | undefined>();
            noted.set(key, guard);
            guards.set(collection, noted);
        },
        changes() {
            return journalChanges({ slotWrites, entryWrites, cells, guards, order });
        },
        isRestored() {
            const { altersExistingState, cellChanges, slotAdditions, entryAdditions } = journalChanges({
                slotWrites,
                entryWrites,
                cells,
                guards,
                order
            });
            return !altersExistingState && [ cellChanges, slotAdditions, entryAdditions ].every(function (changes) {
                return changes.length === 0;
            });
        }
    };
}
