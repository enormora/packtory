import { constant } from 'remeda';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import type {
    AbstractValue,
    AllocatedRecord,
    BindingCell,
    BindingReference,
    EntryKey,
    PropertySlot,
    SlotEntries
} from './abstract-value.ts';

export type FillGuard = { readonly scope: TypeScriptMorphNode; };

type SlotAddition = { readonly record: AllocatedRecord; readonly key: string; readonly writtenFirst: boolean; };

type EntryAddition = {
    readonly collection: AllocatedRecord;
    readonly key: EntryKey;
    readonly guard: FillGuard | undefined;
};

export type CellChange = { readonly cell: BindingCell; readonly value: AbstractValue; };

export type JournalChanges = {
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
