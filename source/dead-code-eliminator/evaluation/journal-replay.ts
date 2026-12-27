import { constant, zip } from 'remeda';
import { match } from 'ts-pattern';
import type { PropertySlot, SlotEntries } from './abstract-value.ts';
import type { Dependency, DependencySources, JournalOperation } from './journal-recording.ts';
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

function dependencyCheckOf(operation: Dependency): DependencyCheck {
    return match(operation)
        .with({ kind: 'trust' }, function (decision): DependencyCheck {
            return function (sources) {
                return sources.trust(decision.allocation) === decision.trusted;
            };
        })
        .with({ kind: 'constant' }, function (read): DependencyCheck {
            return function (sources) {
                return valuesAgree(sources.readConstant(read.identifier), read.value);
            };
        })
        .with({ dependency: false }, function (): DependencyCheck {
            return constant(true);
        })
        .with({ kind: 'slot-peek' }, { kind: 'slot-read' }, function (read): DependencyCheck {
            return function (sources) {
                return sameSlot(sources.journal.peekSlot(read.record, read.key), read.slot);
            };
        })
        .with({ kind: 'presence' }, function (read): DependencyCheck {
            return function (sources) {
                return sources.journal.peekSlot(read.record, read.key) !== undefined === read.present;
            };
        })
        .with({ kind: 'enumeration' }, { kind: 'enumeration-peek' }, function (read): DependencyCheck {
            return function (sources) {
                return sameEntries(sources.journal.peekEntries(read.record), read.entries);
            };
        })
        .with({ kind: 'entry-read' }, function (read): DependencyCheck {
            return function (sources) {
                return valuesAgree(sources.journal.entry(read.record, read.key), read.value);
            };
        })
        .with({ kind: 'cell-read' }, function (read): DependencyCheck {
            return function (sources) {
                return valuesAgree(sources.journal.cell(read.cell).value, read.value);
            };
        })
        .exhaustive();
}

function isDependency(operation: JournalOperation): operation is Dependency {
    return Object.hasOwn(operation, 'dependency');
}

export function dependencyChecks(operations: readonly JournalOperation[]): readonly DependencyCheck[] {
    return operations.filter(isDependency).map(dependencyCheckOf);
}

export function checksHold(checks: readonly DependencyCheck[], sources: DependencySources): boolean {
    return checks.every(function (check) {
        return check(sources);
    });
}

export function clonedOperation(operation: JournalOperation, cloning: ValueCloning): JournalOperation {
    return match(operation)
        .with({ kind: 'slot-write' }, function (write) {
            return { ...write, slot: cloning.slot(write.slot) };
        })
        .with({ kind: 'entry-write' }, function (write) {
            const value = write.value === undefined ? undefined : cloning.value(write.value);
            return { ...write, key: cloning.key(write.key), value };
        })
        .with({ kind: 'fill-guard' }, function (note) {
            return { ...note, record: cloning.record(note.record), key: cloning.key(note.key) };
        })
        .with({ kind: 'cell-write' }, function (write) {
            return { ...write, value: cloning.value(write.value) };
        })
        .otherwise(function (read) {
            return read;
        });
}

export type ReplayStep = (journal: StateJournal, cloning: ValueCloning) => void;

export function replayStepOf(operation: JournalOperation): ReplayStep {
    return match(operation)
        .with({ kind: 'slot-read' }, function (read): ReplayStep {
            return function (journal) {
                journal.ownSlot(read.record, read.key);
            };
        })
        .with({ kind: 'presence' }, function (read): ReplayStep {
            return function (journal) {
                journal.hasOwnSlot(read.record, read.key);
            };
        })
        .with({ kind: 'enumeration' }, function (read): ReplayStep {
            return function (journal) {
                journal.ownEntries(read.record);
            };
        })
        .with({ kind: 'slot-write' }, function (write): ReplayStep {
            return function (journal, cloning) {
                journal.defineSlot(write.record, write.key, cloning.slot(write.slot));
            };
        })
        .with({ kind: 'entry-write' }, function (write): ReplayStep {
            return function (journal, cloning) {
                const value = write.value === undefined ? undefined : cloning.value(write.value);
                journal.defineEntry(write.record, cloning.key(write.key), value);
            };
        })
        .with({ kind: 'fill-guard' }, function (note): ReplayStep {
            return function (journal, cloning) {
                journal.noteFillGuard(cloning.record(note.record), cloning.key(note.key), note.guard);
            };
        })
        .with({ kind: 'cell-write' }, function (write): ReplayStep {
            return function (journal, cloning) {
                journal.cell(write.cell).assign?.(cloning.value(write.value));
            };
        })
        .otherwise(function (): ReplayStep {
            return constant(undefined);
        });
}
