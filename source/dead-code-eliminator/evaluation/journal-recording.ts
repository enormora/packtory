import { constant, isDeepEqual } from 'remeda';
import { match, P } from 'ts-pattern';
import type { Identifier } from 'ts-morph';
import {
    alternativesOf,
    objectOfResult,
    type AbstractValue,
    type Allocation,
    type AllocatedRecord,
    type BindingCell,
    type EntryKey,
    type BindingReference,
    type PropertySlot,
    type SlotEntries
} from './abstract-value.ts';
import { slotsAgree, valuesAgree, type FillGuard, type StateJournal } from './state-journal.ts';
import { isRecordKey, type ValueCloning } from './value-cloning.ts';

type SlotAccess<Kind extends string> = {
    readonly kind: Kind;
    readonly record: AllocatedRecord;
    readonly key: string;
    readonly slot: PropertySlot | undefined;
    readonly dependency: boolean;
};

type SlotRead = SlotAccess<'slot-peek'> | SlotAccess<'slot-read'>;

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

type Enumeration = EnumerationOf<'enumeration'> | EnumerationOf<'enumeration-peek'>;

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

type FillGuardNote = {
    readonly kind: 'fill-guard';
    readonly record: AllocatedRecord;
    readonly key: EntryKey;
    readonly guard: FillGuard | undefined;
};

type CellWrite = { readonly kind: 'cell-write'; readonly cell: BindingCell; readonly value: AbstractValue; };

type Dependency = CellRead | ConstantRead | EntryRead | Enumeration | PresenceTest | SlotRead | TrustDecision;

export type JournalOperation = CellWrite | Dependency | EntryWrite | FillGuardNote | SlotWrite;

export type DependencySources = {
    readonly journal: StateJournal;
    readonly trust: (allocation: Allocation) => boolean;
    readonly readConstant: (identifier: Identifier) => AbstractValue | undefined;
};

export type JournalRecording = DependencySources & {
    readonly operations: () => readonly JournalOperation[];
    readonly isReplayable: () => boolean;
};

type Recorder = {
    readonly fresh: Allocation;
    readonly noteDependency: (operation: Dependency) => void;
    readonly noteWrite: (isWritten: boolean, operation: JournalOperation) => void;
    readonly noteGuard: (operation: FillGuardNote) => void;
    readonly invalidate: () => void;
    readonly slotIsWritten: (record: AllocatedRecord, key: string) => boolean;
    readonly recordIsWritten: (record: AllocatedRecord) => boolean;
    readonly entryIsWritten: (record: AllocatedRecord, key: EntryKey) => boolean;
    readonly cellIsWritten: (cell: BindingCell) => boolean;
};

function holdsFreshObject(value: AbstractValue | undefined, fresh: Allocation): boolean {
    return value !== undefined && alternativesOf(value).some(function (alternative) {
        return objectOfResult(alternative)?.allocation === fresh;
    });
}

function slotHoldsFreshObject(slot: PropertySlot | undefined, fresh: Allocation): boolean {
    return [ slot?.value, slot?.getter, slot?.setter ].some(function (value) {
        return holdsFreshObject(value, fresh);
    });
}

type OperationOf<Kind extends JournalOperation['kind']> = Extract<JournalOperation, { readonly kind: Kind; }>;

type OperationGuard<Kind extends JournalOperation['kind']> = (
    operation: JournalOperation
) => operation is OperationOf<Kind>;

function isOperationOf<Kind extends JournalOperation['kind']>(...kinds: readonly Kind[]): OperationGuard<Kind> {
    const accepted: readonly string[] = kinds;
    return function (operation): operation is OperationOf<Kind> {
        return accepted.includes(operation.kind);
    };
}

function readsFreshObject(operation: Dependency, fresh: Allocation): boolean {
    return match(operation)
        .with(P.when(isOperationOf('presence', 'trust')), constant(false))
        .with(P.when(isOperationOf('entry-read', 'cell-read', 'constant')), function (read) {
            return holdsFreshObject(read.value, fresh);
        })
        .with(P.when(isOperationOf('slot-peek', 'slot-read')), function (read) {
            return slotHoldsFreshObject(read.slot, fresh);
        })
        .with(P.when(isOperationOf('enumeration', 'enumeration-peek')), function (read) {
            return read.entries?.some(function ([ , slot ]) {
                return slotHoldsFreshObject(slot, fresh);
            }) === true;
        })
        .exhaustive();
}

function recordedCell(recorder: Recorder, cell: BindingCell, reference: BindingReference): BindingReference {
    function readValue(): AbstractValue {
        const { value } = reference;
        recorder.noteDependency({ kind: 'cell-read', cell, value, dependency: !recorder.cellIsWritten(cell) });
        return value;
    }
    const { assign } = reference;
    if (assign === undefined) {
        return {
            get value() {
                return readValue();
            }
        };
    }
    return {
        get value() {
            return readValue();
        },
        assign(value) {
            const assigned = assign(value);
            recorder.noteWrite(true, { kind: 'cell-write', cell, value });
            return assigned;
        }
    };
}

function slotRead(recorder: Recorder, kind: SlotRead['kind'], read: StateJournal['ownSlot']): StateJournal['ownSlot'] {
    return function (record, key) {
        const slot = read(record, key);
        recorder.noteDependency({ kind, record, key, slot, dependency: !recorder.slotIsWritten(record, key) });
        return slot;
    };
}

function enumeration(
    recorder: Recorder,
    kind: Enumeration['kind'],
    read: StateJournal['ownEntries']
): StateJournal['ownEntries'] {
    return function (record) {
        const entries = read(record);
        recorder.noteDependency({ kind, record, entries, dependency: !recorder.recordIsWritten(record) });
        return entries;
    };
}

function recordingSlotAccess(journal: StateJournal, recorder: Recorder): Partial<StateJournal> {
    return {
        peekSlot: slotRead(recorder, 'slot-peek', journal.peekSlot),
        ownSlot: slotRead(recorder, 'slot-read', journal.ownSlot),
        peekEntries: enumeration(recorder, 'enumeration-peek', journal.peekEntries),
        ownEntries: enumeration(recorder, 'enumeration', journal.ownEntries),
        hasOwnSlot(record, key) {
            const present = journal.hasOwnSlot(record, key);
            const dependency = !recorder.slotIsWritten(record, key);
            recorder.noteDependency({ kind: 'presence', record, key, present, dependency });
            return present;
        },
        defineSlot(record, key, slot) {
            const defined = journal.defineSlot(record, key, slot);
            recorder.noteWrite(defined, { kind: 'slot-write', record, key, slot });
            return defined;
        }
    };
}

function recordingEntryAccess(journal: StateJournal, recorder: Recorder): Partial<StateJournal> {
    return {
        entry(record, key) {
            const value = journal.entry(record, key);
            const isFreshKey = isRecordKey(key) && key.allocation === recorder.fresh;
            const dependency = !isFreshKey && !recorder.entryIsWritten(record, key);
            recorder.noteDependency({ kind: 'entry-read', record, key, value, dependency });
            return value;
        },
        defineEntry(record, key, value) {
            const defined = journal.defineEntry(record, key, value);
            recorder.noteWrite(defined, { kind: 'entry-write', record, key, value });
            return defined;
        },
        noteFillGuard(record, key, guard) {
            journal.noteFillGuard(record, key, guard);
            recorder.noteGuard({ kind: 'fill-guard', record, key, guard });
        }
    };
}

function invalidating<Result>(recorder: Recorder, read: () => Result): () => Result {
    return function () {
        recorder.invalidate();
        return read();
    };
}

function createRecordingJournal(journal: StateJournal, recorder: Recorder): StateJournal {
    return {
        ...journal,
        ...recordingSlotAccess(journal, recorder),
        ...recordingEntryAccess(journal, recorder),
        cell(cell) {
            return recordedCell(recorder, cell, journal.cell(cell));
        },
        changes: invalidating(recorder, journal.changes),
        isRestored: invalidating(recorder, journal.isRestored),
        commit(record) {
            recorder.invalidate();
            journal.commit(record);
        }
    };
}

type RecorderLog = Recorder & {
    readonly operations: () => readonly JournalOperation[];
    readonly isReplayable: () => boolean;
};

type WrittenState = Pick<Recorder, 'cellIsWritten' | 'entryIsWritten' | 'recordIsWritten' | 'slotIsWritten'> & {
    readonly mark: (operation: JournalOperation) => void;
};

function createWrittenState(): WrittenState {
    const slots = new Map<AllocatedRecord, Set<string>>();
    const entries = new Map<AllocatedRecord, Set<EntryKey>>();
    const cells = new Set<BindingCell>();
    function slotKeysOf(record: AllocatedRecord): Set<string> {
        const keys = slots.get(record) ?? new Set<string>();
        slots.set(record, keys);
        return keys;
    }
    function entryKeysOf(record: AllocatedRecord): Set<EntryKey> {
        const keys = entries.get(record) ?? new Set<EntryKey>();
        entries.set(record, keys);
        return keys;
    }
    return {
        mark(operation) {
            match(operation)
                .with(P.when(isOperationOf('slot-write')), function (write) {
                    slotKeysOf(write.record).add(write.key);
                })
                .with(P.when(isOperationOf('entry-write')), function (write) {
                    entryKeysOf(write.record).add(write.key);
                })
                .with(P.when(isOperationOf('cell-write')), function (write) {
                    cells.add(write.cell);
                })
                .otherwise(constant(undefined));
        },
        slotIsWritten(record, key) {
            return slots.get(record)?.has(key) === true;
        },
        recordIsWritten(record) {
            return slots.has(record);
        },
        entryIsWritten(record, key) {
            return entries.get(record)?.has(key) === true;
        },
        cellIsWritten(cell) {
            return cells.has(cell);
        }
    };
}

function createRecorder(fresh: Allocation, acceptsWrites: boolean): RecorderLog {
    const written = createWrittenState();
    const operations: JournalOperation[] = [];
    const state = { replayable: acceptsWrites };
    return {
        ...written,
        fresh,
        noteDependency(operation) {
            if (operation.dependency && readsFreshObject(operation, fresh)) {
                state.replayable = false;
            }
            operations.push(operation);
        },
        noteWrite(isWritten, operation) {
            written.mark(operation);
            if (!isWritten) {
                state.replayable = false;
            }
            operations.push(operation);
        },
        noteGuard(operation) {
            operations.push(operation);
        },
        invalidate() {
            state.replayable = false;
        },
        operations() {
            return operations;
        },
        isReplayable() {
            return state.replayable;
        }
    };
}

export function createJournalRecording(sources: DependencySources, fresh: Allocation): JournalRecording {
    const recorder = createRecorder(fresh, sources.journal.acceptsWrites);
    return {
        journal: createRecordingJournal(sources.journal, recorder),
        trust(allocation) {
            const trusted = sources.trust(allocation);
            recorder.noteDependency({ kind: 'trust', allocation, trusted, dependency: true });
            return trusted;
        },
        readConstant(identifier) {
            const value = sources.readConstant(identifier);
            recorder.noteDependency({ kind: 'constant', identifier, value, dependency: true });
            return value;
        },
        operations: recorder.operations,
        isReplayable: recorder.isReplayable
    };
}

function sameSlot(current: PropertySlot | undefined, recorded: PropertySlot | undefined): boolean {
    return current === undefined ? recorded === undefined : slotsAgree(recorded, current);
}

function entryKey([ key ]: SlotEntries[number]): string {
    return key;
}

function sameEntries(current: SlotEntries | undefined, recorded: SlotEntries | undefined): boolean {
    if (current === undefined || recorded === undefined) {
        return current === recorded;
    }
    const recordedSlots = new Map(recorded);
    return isDeepEqual(current.map(entryKey), recorded.map(entryKey)) && current.every(function ([ key, slot ]) {
        return slotsAgree(recordedSlots.get(key), slot);
    });
}

function dependencyHolds(operation: Dependency, sources: DependencySources): boolean {
    const { journal } = sources;
    return match(operation)
        .with(P.when(isOperationOf('trust')), function (decision) {
            return sources.trust(decision.allocation) === decision.trusted;
        })
        .with(P.when(isOperationOf('constant')), function (read) {
            return valuesAgree(sources.readConstant(read.identifier), read.value);
        })
        .with({ dependency: false }, constant(true))
        .with(P.when(isOperationOf('slot-peek', 'slot-read')), function (read) {
            return sameSlot(journal.peekSlot(read.record, read.key), read.slot);
        })
        .with(P.when(isOperationOf('presence')), function (read) {
            return journal.peekSlot(read.record, read.key) !== undefined === read.present;
        })
        .with(P.when(isOperationOf('enumeration', 'enumeration-peek')), function (read) {
            return sameEntries(journal.peekEntries(read.record), read.entries);
        })
        .with(P.when(isOperationOf('entry-read')), function (read) {
            return valuesAgree(journal.entry(read.record, read.key), read.value);
        })
        .with(P.when(isOperationOf('cell-read')), function (read) {
            return valuesAgree(journal.cell(read.cell).value, read.value);
        })
        .exhaustive();
}

function isDependency(operation: JournalOperation): operation is Dependency {
    return !isOperationOf('cell-write', 'entry-write', 'fill-guard', 'slot-write')(operation);
}

export function dependenciesHold(operations: readonly JournalOperation[], sources: DependencySources): boolean {
    return operations.filter(isDependency).every(function (operation) {
        return dependencyHolds(operation, sources);
    });
}

export function clonedOperation(operation: JournalOperation, cloning: ValueCloning): JournalOperation {
    return match(operation)
        .with(P.when(isOperationOf('slot-write')), function (write) {
            return { ...write, slot: cloning.slot(write.slot) };
        })
        .with(P.when(isOperationOf('entry-write')), function (write) {
            const value = write.value === undefined ? undefined : cloning.value(write.value);
            return { ...write, key: cloning.key(write.key), value };
        })
        .with(P.when(isOperationOf('fill-guard')), function (note) {
            const record = cloning.key(note.record);
            return { ...note, record: isRecordKey(record) ? record : note.record, key: cloning.key(note.key) };
        })
        .with(P.when(isOperationOf('cell-write')), function (write) {
            return { ...write, value: cloning.value(write.value) };
        })
        .otherwise(function (read) {
            return read;
        });
}

export function replayOperation(operation: JournalOperation, journal: StateJournal): void {
    match(operation)
        .with(P.when(isOperationOf('slot-read')), function (read) {
            journal.ownSlot(read.record, read.key);
        })
        .with(P.when(isOperationOf('presence')), function (read) {
            journal.hasOwnSlot(read.record, read.key);
        })
        .with(P.when(isOperationOf('enumeration')), function (read) {
            journal.ownEntries(read.record);
        })
        .with(P.when(isOperationOf('slot-write')), function (write) {
            journal.defineSlot(write.record, write.key, write.slot);
        })
        .with(P.when(isOperationOf('entry-write')), function (write) {
            journal.defineEntry(write.record, write.key, write.value);
        })
        .with(P.when(isOperationOf('fill-guard')), function (note) {
            journal.noteFillGuard(note.record, note.key, note.guard);
        })
        .with(P.when(isOperationOf('cell-write')), function (write) {
            journal.cell(write.cell).assign?.(write.value);
        })
        .otherwise(constant(undefined));
}
