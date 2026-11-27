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

function recordIsRestored(base: AllocatedRecord, written: ReadonlyMap<string, PropertySlot>): boolean {
    return Array.from(written).every(function ([ key, slot ]) {
        return slotsAgree(base.ownSlot(key), slot);
    });
}

export function createReadOnlyJournal(journal: StateJournal): StateJournal {
    return {
        ownSlot: journal.ownSlot,
        ownEntries: journal.ownEntries,
        defineSlot: constant(false),
        cell(cell) {
            return { value: journal.cell(cell).value };
        },
        isRestored: journal.isRestored,
        commit: constant(undefined)
    };
}

export function createStateJournal(): StateJournal {
    const copies = new Map<AllocatedRecord, AllocatedRecord>();
    const writes = new Map<AllocatedRecord, Map<string, PropertySlot>>();
    const cells = new Map<BindingCell, CellValue>();
    function currentRecord(record: AllocatedRecord): AllocatedRecord {
        return copies.get(record) ?? record;
    }
    return {
        ownSlot(record, key) {
            return currentRecord(record).ownSlot(key);
        },
        ownEntries(record) {
            return currentRecord(record).ownEntries();
        },
        defineSlot(record, key, slot) {
            const copy = copies.get(record) ?? record.copy();
            const written = writes.get(record) ?? new Map<string, PropertySlot>();
            copies.set(record, copy);
            writes.set(record, written);
            const defined = copy.defineSlot(key, slot);
            if (defined) {
                written.set(key, slot);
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
            const written = writes.get(record) ?? new Map<string, PropertySlot>();
            for (const [ key, slot ] of written) {
                record.defineSlot(key, slot);
            }
            copies.delete(record);
            writes.delete(record);
        },
        isRestored() {
            const recordsRestored = Array.from(writes).every(function ([ base, written ]) {
                return recordIsRestored(base, written);
            });
            return recordsRestored && Array.from(cells).every(function ([ cell, current ]) {
                return valuesAgree(cell.value, current.value);
            });
        }
    };
}
