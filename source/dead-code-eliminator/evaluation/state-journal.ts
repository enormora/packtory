import { constant } from 'remeda';
import {
    strictlyEqualResults,
    type AbstractValue,
    type AllocatedRecord,
    type BindingCell,
    type BindingReference,
    type PropertySlot,
    type SlotEntries
} from './abstract-value.ts';

export type StateJournal = {
    readonly ownSlot: (record: AllocatedRecord, key: string) => PropertySlot | undefined;
    readonly ownEntries: (record: AllocatedRecord) => SlotEntries | undefined;
    readonly defineSlot: (record: AllocatedRecord, key: string, slot: PropertySlot) => boolean;
    readonly entry: (record: AllocatedRecord, key: unknown) => AbstractValue | undefined;
    readonly defineEntry: (record: AllocatedRecord, key: unknown, value: AbstractValue | undefined) => boolean;
    readonly cell: (cell: BindingCell) => BindingReference;
    readonly isRestored: () => boolean;
    readonly commit: (record: AllocatedRecord) => void;
};

type CellValue = { readonly value: AbstractValue; };

function valuesAgree(left: AbstractValue | undefined, right: AbstractValue | undefined): boolean {
    return left === right || left !== undefined && right !== undefined && strictlyEqualResults(left, right) === true;
}

function attributesAgree(base: PropertySlot, current: PropertySlot): boolean {
    return base.writable === current.writable && base.enumerable === current.enumerable &&
        base.configurable === current.configurable;
}

function slotsAgree(base: PropertySlot | undefined, current: PropertySlot): boolean {
    return base !== undefined && attributesAgree(base, current) && valuesAgree(base.value, current.value) &&
        valuesAgree(base.getter, current.getter) && valuesAgree(base.setter, current.setter);
}

function slotsAreRestored(base: AllocatedRecord, written: ReadonlyMap<string, PropertySlot>): boolean {
    return Array.from(written).every(function ([ key, slot ]) {
        return slotsAgree(base.ownSlot(key), slot);
    });
}

function entriesAreRestored(base: AllocatedRecord, written: ReadonlyMap<unknown, AbstractValue | undefined>): boolean {
    return Array.from(written).every(function ([ key, value ]) {
        return valuesAgree(base.entry(key), value);
    });
}

export function createReadOnlyJournal(journal: StateJournal): StateJournal {
    return {
        ownSlot: journal.ownSlot,
        ownEntries: journal.ownEntries,
        defineSlot: constant(false),
        entry: journal.entry,
        defineEntry: constant(false),
        cell(cell) {
            return { value: journal.cell(cell).value };
        },
        isRestored: journal.isRestored,
        commit: constant(undefined)
    };
}

export function createStateJournal(): StateJournal {
    const copies = new Map<AllocatedRecord, AllocatedRecord>();
    const slotWrites = new Map<AllocatedRecord, Map<string, PropertySlot>>();
    const entryWrites = new Map<AllocatedRecord, Map<unknown, AbstractValue | undefined>>();
    const cells = new Map<BindingCell, CellValue>();
    function currentRecord(record: AllocatedRecord): AllocatedRecord {
        return copies.get(record) ?? record;
    }
    function writtenSlots(record: AllocatedRecord): Map<string, PropertySlot> {
        const written = slotWrites.get(record) ?? new Map<string, PropertySlot>();
        slotWrites.set(record, written);
        return written;
    }
    function writtenEntries(record: AllocatedRecord): Map<unknown, AbstractValue | undefined> {
        const written = entryWrites.get(record) ?? new Map<unknown, AbstractValue | undefined>();
        entryWrites.set(record, written);
        return written;
    }
    function writableCopy(record: AllocatedRecord): AllocatedRecord {
        const copy = currentRecord(record) === record ? record.copy() : currentRecord(record);
        copies.set(record, copy);
        return copy;
    }
    return {
        ownSlot(record, key) {
            return currentRecord(record).ownSlot(key);
        },
        ownEntries(record) {
            return currentRecord(record).ownEntries();
        },
        defineSlot(record, key, slot) {
            const defined = writableCopy(record).defineSlot(key, slot);
            if (defined) {
                writtenSlots(record).set(key, slot);
            }
            return defined;
        },
        entry(record, key) {
            return currentRecord(record).entry(key);
        },
        defineEntry(record, key, value) {
            const defined = writableCopy(record).defineEntry(key, value);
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
            copies.delete(record);
            slotWrites.delete(record);
            entryWrites.delete(record);
        },
        isRestored() {
            const slotsRestored = Array.from(slotWrites).every(function ([ base, written ]) {
                return slotsAreRestored(base, written);
            });
            const entriesRestored = Array.from(entryWrites).every(function ([ base, written ]) {
                return entriesAreRestored(base, written);
            });
            return slotsRestored && entriesRestored && Array.from(cells).every(function ([ cell, current ]) {
                return valuesAgree(cell.value, current.value);
            });
        }
    };
}
