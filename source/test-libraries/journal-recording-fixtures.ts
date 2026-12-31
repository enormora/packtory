import type { Identifier } from 'ts-morph';
import {
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type Allocation,
    type BindingCell,
    type PropertySlot
} from '../dead-code-eliminator/evaluation/abstract-value.ts';
import {
    createJournalRecording,
    type JournalRecording
} from '../dead-code-eliminator/evaluation/journal-recording.ts';
import { checksHold, dependencyChecks, replayStepOf } from '../dead-code-eliminator/evaluation/journal-replay.ts';
import { createCollectionRecord, createOrdinaryRecord } from '../dead-code-eliminator/evaluation/allocated-record.ts';
import type { StateJournal } from '../dead-code-eliminator/evaluation/state-journal.ts';
import { createValueCloning } from '../dead-code-eliminator/evaluation/value-cloning.ts';
import { createStateJournal } from '../dead-code-eliminator/evaluation/journal-creation.ts';
import type { DependencySources, JournalOperation } from '../dead-code-eliminator/evaluation/journal-operation.ts';
import { createProject } from './typescript-project.ts';

export const preexisting: Allocation = {};
export const fresh: Allocation = {};

export type JournalAction = (recorder: JournalRecording) => unknown;

export function identifier(): Identifier {
    return createProject().createSourceFile('input.js', 'value;').getFirstDescendantByKindOrThrow(80);
}

export function trusting(journal: StateJournal): DependencySources {
    return {
        journal,
        trust() {
            return true;
        },
        readConstant() {
            return undefined;
        }
    };
}

export function recordWithSlot(slot: PropertySlot): AllocatedRecord {
    const record = createOrdinaryRecord(preexisting, null);
    record.defineSlot('value', slot);
    return record;
}

export function recordWithValue(value: AbstractValue): AllocatedRecord {
    return recordWithSlot(dataSlot(value));
}

export function collectionHolding(value: AbstractValue): AllocatedRecord {
    const collection = createCollectionRecord(preexisting, 'Map');
    collection.defineEntry('key', value);
    return collection;
}

export function createRecording(journal: StateJournal = createStateJournal()): JournalRecording {
    return createJournalRecording(trusting(journal), fresh);
}

export function recorded(actions: readonly JournalAction[]): JournalRecording {
    const recorder = createRecording();
    for (const action of actions) {
        action(recorder);
    }
    return recorder;
}

export function flagsOf(operations: readonly JournalOperation[]): readonly string[] {
    return operations.map(function (operation) {
        return Object.hasOwn(operation, 'dependency')
            ? `${operation.kind}:${String((operation as { readonly dependency: boolean; }).dependency)}`
            : operation.kind;
    });
}

export function holdsIn(journal: StateJournal): (operations: readonly JournalOperation[]) => boolean {
    return function (operations) {
        return checksHold(dependencyChecks(operations), trusting(journal));
    };
}

export function changedJournal(record: AllocatedRecord, collection: AllocatedRecord, cell: BindingCell): StateJournal {
    const journal = createStateJournal();
    journal.defineSlot(record, 'value', dataSlot({ value: 2 }));
    journal.defineSlot(record, 'missing', dataSlot({ value: 3 }));
    journal.defineEntry(collection, 'key', { value: 1 });
    journal.cell(cell).assign?.({ value: 2 });
    return journal;
}

export function replay(operation: JournalOperation, journal: StateJournal): void {
    replayStepOf(operation)(journal, createValueCloning(fresh, fresh, []));
}

export function writtenFirstAfter(between: (record: AllocatedRecord) => JournalOperation): readonly boolean[] {
    const record = createOrdinaryRecord(preexisting, null);
    const journal = createStateJournal();
    replay({ kind: 'slot-read', record, key: 'value', slot: undefined, dependency: true }, journal);
    replay(between(record), journal);
    replay({ kind: 'slot-write', record, key: 'value', slot: dataSlot({ value: 1 }) }, journal);
    return journal.changes().slotAdditions.map(function (addition) {
        return addition.writtenFirst;
    });
}
