import type { AbstractValue, AllocatedRecord, BindingCell, EntryKey, PropertySlot } from './abstract-value.ts';
import { createSlotAccessOrder, type SlotAccessOrder } from './slot-access-order.ts';
import { valuesAgree } from './value-equality.ts';
import { slotsAgree } from './slot-agreement.ts';
import type { FillGuard, JournalChanges, StateJournal } from './state-journal.ts';

type RecordCopies = {
    readonly current: (record: AllocatedRecord) => AllocatedRecord;
    readonly writable: (record: AllocatedRecord) => AllocatedRecord;
    readonly release: (record: AllocatedRecord) => void;
};

type CellValue = { readonly value: AbstractValue; };

type JournalWrites = {
    readonly slotWrites: ReadonlyMap<AllocatedRecord, ReadonlyMap<string, PropertySlot>>;
    readonly entryWrites: ReadonlyMap<AllocatedRecord, ReadonlyMap<EntryKey, AbstractValue | undefined>>;
    readonly cells: ReadonlyMap<BindingCell, CellValue>;
    readonly guards: ReadonlyMap<AllocatedRecord, ReadonlyMap<EntryKey, FillGuard | undefined>>;
    readonly order: SlotAccessOrder;
};

type WriteChanges<Addition> = { readonly updated: boolean; readonly additions: readonly Addition[]; };

function classifyWrites<Key, Value, Addition>(
    writes: ReadonlyMap<AllocatedRecord, ReadonlyMap<Key, Value>>,
    read: (record: AllocatedRecord, key: Key) => Value | undefined,
    agree: (before: Value | undefined, after: Value) => boolean,
    addition: (record: AllocatedRecord, key: Key) => Addition
): WriteChanges<Addition> {
    let updated = false;
    const additions: Addition[] = [];
    for (const [ record, written ] of writes) {
        for (const [ key, value ] of written) {
            const before = read(record, key);
            if (!agree(before, value)) {
                if (before === undefined) {
                    additions.push(addition(record, key));
                } else {
                    updated = true;
                }
            }
        }
    }
    return { updated, additions };
}

function journalChanges(writes: JournalWrites): JournalChanges {
    const slots = classifyWrites(
        writes.slotWrites,
        function (record, key) {
            return record.ownSlot(key);
        },
        slotsAgree,
        function (record, key) {
            return { record, key, writtenFirst: writes.order.writtenFirst(record, key) };
        }
    );
    const entries = classifyWrites(
        writes.entryWrites,
        function (collection, key) {
            return collection.entry(key);
        },
        valuesAgree,
        function (collection, key) {
            return { collection, key, guard: writes.guards.get(collection)?.get(key) };
        }
    );
    const cellChanges = Array
        .from(writes.cells)
        .filter(function ([ cell, current ]) {
            return !valuesAgree(cell.value, current.value);
        })
        .map(function ([ cell, current ]) {
            return { cell, value: current.value };
        });
    return {
        altersExistingState: slots.updated || entries.updated,
        cellChanges,
        slotAdditions: slots.additions,
        entryAdditions: entries.additions
    };
}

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
    function readChanges(): JournalChanges {
        return journalChanges({ slotWrites, entryWrites, cells, guards, order });
    }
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
        changes: readChanges,
        isRestored() {
            const { altersExistingState, cellChanges, slotAdditions, entryAdditions } = readChanges();
            return !altersExistingState && [ cellChanges, slotAdditions, entryAdditions ].every(function (changes) {
                return changes.length === 0;
            });
        }
    };
}
