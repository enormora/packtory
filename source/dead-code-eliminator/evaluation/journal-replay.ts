import { zip } from 'remeda';
import type { AbstractValue, PropertySlot, SlotEntries } from './abstract-value.ts';
import type {
    Dependency,
    DependencySources,
    JournalOperation,
    JournalRead,
    JournalWrite
} from './journal-recording.ts';
import { slotsAgree, valuesAgree, type StateJournal } from './state-journal.ts';
import type { ValueCloning } from './value-cloning.ts';

function sameSlot(current: PropertySlot | undefined, recorded: PropertySlot | undefined): boolean {
    return current === undefined ? recorded === undefined : slotsAgree(recorded, current);
}

function sameEntries(current: SlotEntries | undefined, recorded: SlotEntries | undefined): boolean {
    if (current === undefined || recorded === undefined) {
        return current === recorded;
    }
    return current.length === recorded.length && zip(current, recorded).every(function ([
        [ key, slot ],
        [ recordedKey, recordedSlot ]
    ]) {
        return key === recordedKey && slotsAgree(recordedSlot, slot);
    });
}

export type DependencyCheck = (sources: DependencySources) => boolean;

function readStillHolds(read: JournalRead, journal: StateJournal): boolean {
    if (read.kind === 'presence') {
        const isPresent = journal.peekSlot(read.record, read.key) !== undefined;
        return isPresent === read.present;
    }
    if (read.kind === 'entry-read') {
        return valuesAgree(journal.entry(read.record, read.key), read.value);
    }
    if (read.kind === 'cell-read') {
        return valuesAgree(journal.cell(read.cell).value, read.value);
    }
    return read.kind === 'enumeration' || read.kind === 'enumeration-peek'
        ? sameEntries(journal.peekEntries(read.record), read.entries)
        : sameSlot(journal.peekSlot(read.record, read.key), read.slot);
}

function dependencyHolds(operation: Dependency, sources: DependencySources): boolean {
    if (operation.kind === 'trust') {
        return sources.trust(operation.allocation) === operation.trusted;
    }
    if (operation.kind === 'constant') {
        return valuesAgree(sources.readConstant(operation.identifier), operation.value);
    }
    return !operation.dependency || readStillHolds(operation, sources.journal);
}

function isDependency(operation: JournalOperation): operation is Dependency {
    return Object.hasOwn(operation, 'dependency');
}

export function dependencyChecks(operations: readonly JournalOperation[]): readonly DependencyCheck[] {
    return operations.filter(isDependency).map(function (operation): DependencyCheck {
        return function (sources) {
            return dependencyHolds(operation, sources);
        };
    });
}

export function checksHold(checks: readonly DependencyCheck[], sources: DependencySources): boolean {
    return checks.every(function (check) {
        return check(sources);
    });
}

function isWrite(operation: JournalOperation): operation is JournalWrite {
    return !isDependency(operation);
}

function clonedEntryValue(value: AbstractValue | undefined, cloning: ValueCloning): AbstractValue | undefined {
    return value === undefined ? undefined : cloning.value(value);
}

function clonedWrite(write: JournalWrite, cloning: ValueCloning): JournalWrite {
    if (write.kind === 'slot-write') {
        return { ...write, slot: cloning.slot(write.slot) };
    }
    if (write.kind === 'entry-write') {
        const value = clonedEntryValue(write.value, cloning);
        return { ...write, key: cloning.key(write.key), value };
    }
    return write.kind === 'fill-guard'
        ? { ...write, record: cloning.record(write.record), key: cloning.key(write.key) }
        : { ...write, value: cloning.value(write.value) };
}

export function clonedOperation(operation: JournalOperation, cloning: ValueCloning): JournalOperation {
    return isWrite(operation) ? clonedWrite(operation, cloning) : operation;
}

function repeatRead(read: Dependency, journal: StateJournal): void {
    if (read.kind === 'slot-read') {
        journal.ownSlot(read.record, read.key);
    } else if (read.kind === 'presence') {
        journal.hasOwnSlot(read.record, read.key);
    } else if (read.kind === 'enumeration') {
        journal.ownEntries(read.record);
    }
}

function repeatWrite(write: JournalWrite, journal: StateJournal, cloning: ValueCloning): void {
    if (write.kind === 'slot-write') {
        journal.defineSlot(write.record, write.key, cloning.slot(write.slot));
    } else if (write.kind === 'entry-write') {
        const value = clonedEntryValue(write.value, cloning);
        journal.defineEntry(write.record, cloning.key(write.key), value);
    } else if (write.kind === 'fill-guard') {
        journal.noteFillGuard(cloning.record(write.record), cloning.key(write.key), write.guard);
    } else {
        journal.cell(write.cell).assign?.(cloning.value(write.value));
    }
}

export type ReplayStep = (journal: StateJournal, cloning: ValueCloning) => void;

export function replayStepOf(operation: JournalOperation): ReplayStep {
    return function (journal, cloning) {
        if (isWrite(operation)) {
            repeatWrite(operation, journal, cloning);
        } else {
            repeatRead(operation, journal);
        }
    };
}
