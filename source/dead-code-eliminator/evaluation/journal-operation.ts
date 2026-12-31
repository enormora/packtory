import type { Identifier } from 'ts-morph';
import type {
    AbstractValue,
    Allocation,
    AllocatedRecord,
    BindingCell,
    EntryKey,
    PropertySlot,
    SlotEntries
} from './abstract-value.ts';
import type { FillGuard, StateJournal } from './state-journal.ts';

type SlotAccess<Kind extends string> = {
    readonly kind: Kind;
    readonly record: AllocatedRecord;
    readonly key: string;
    readonly slot: PropertySlot | undefined;
    readonly dependency: boolean;
};

export type SlotRead = SlotAccess<'slot-peek'> | SlotAccess<'slot-read'>;

type PresenceTest = {
    readonly kind: 'presence';
    readonly record: AllocatedRecord;
    readonly key: string;
    readonly present: boolean;
    readonly dependency: boolean;
};

type EnumerationOf<Kind extends string> = {
    readonly kind: Kind;
    readonly record: AllocatedRecord;
    readonly entries: SlotEntries | undefined;
    readonly dependency: boolean;
};

export type Enumeration = EnumerationOf<'enumeration'> | EnumerationOf<'enumeration-peek'>;

type EntryRead = {
    readonly kind: 'entry-read';
    readonly record: AllocatedRecord;
    readonly key: EntryKey;
    readonly value: AbstractValue | undefined;
    readonly dependency: boolean;
};

type CellRead = {
    readonly kind: 'cell-read';
    readonly cell: BindingCell;
    readonly value: AbstractValue;
    readonly dependency: boolean;
};

type TrustDecision = {
    readonly kind: 'trust';
    readonly allocation: Allocation;
    readonly trusted: boolean;
    readonly dependency: true;
};

type ConstantRead = {
    readonly kind: 'constant';
    readonly identifier: Identifier;
    readonly value: AbstractValue | undefined;
    readonly dependency: true;
};

type SlotWrite = {
    readonly kind: 'slot-write';
    readonly record: AllocatedRecord;
    readonly key: string;
    readonly slot: PropertySlot;
};

type EntryWrite = {
    readonly kind: 'entry-write';
    readonly record: AllocatedRecord;
    readonly key: EntryKey;
    readonly value: AbstractValue | undefined;
};

export type FillGuardNote = {
    readonly kind: 'fill-guard';
    readonly record: AllocatedRecord;
    readonly key: EntryKey;
    readonly guard: FillGuard | undefined;
};

type CellWrite = { readonly kind: 'cell-write'; readonly cell: BindingCell; readonly value: AbstractValue; };

export type ValueRead = CellRead | ConstantRead | EntryRead;

export type JournalRead = CellRead | EntryRead | Enumeration | PresenceTest | SlotRead;

export type Dependency = ConstantRead | JournalRead | TrustDecision;

export type JournalWrite = CellWrite | EntryWrite | FillGuardNote | SlotWrite;

export type JournalOperation = Dependency | JournalWrite;

export type DependencySources = {
    readonly journal: StateJournal;
    readonly trust: (allocation: Allocation) => boolean;
    readonly readConstant: (identifier: Identifier) => AbstractValue | undefined;
};

export function isDependency(operation: JournalOperation): operation is Dependency {
    return Object.hasOwn(operation, 'dependency');
}

export function isWrite(operation: JournalOperation): operation is JournalWrite {
    return !isDependency(operation);
}
