import {
    isPrimitiveResult,
    objectOfResult,
    type AbstractValue,
    type AllocatedRecord,
    type SlotEntries
} from './abstract-value.ts';
import { trustsAllocation, type EvaluationContext } from './evaluation-context.ts';

export type SlotStore = Pick<AllocatedRecord, 'defineEntry' | 'defineSlot' | 'entry' | 'ownEntries' | 'ownSlot'> & {
    readonly hasOwnSlot: (key: string) => boolean;
};

function isFresh(record: AllocatedRecord, context: EvaluationContext): boolean {
    return record.allocation === context.allocation;
}

function journalStore(record: AllocatedRecord, context: EvaluationContext): SlotStore {
    return {
        ownSlot(key) {
            return context.journal.ownSlot(record, key);
        },
        ownEntries() {
            return context.journal.ownEntries(record);
        },
        defineSlot(key, slot) {
            return context.journal.defineSlot(record, key, slot);
        },
        entry(key) {
            return context.journal.entry(record, key);
        },
        defineEntry(key, value) {
            return context.journal.defineEntry(record, key, value);
        },
        hasOwnSlot(key) {
            return context.journal.hasOwnSlot(record, key);
        }
    };
}

function recordStore(record: AllocatedRecord): SlotStore {
    return {
        ownSlot: record.ownSlot,
        ownEntries: record.ownEntries,
        defineSlot: record.defineSlot,
        entry: record.entry,
        defineEntry: record.defineEntry,
        hasOwnSlot(key) {
            return record.ownSlot(key) !== undefined;
        }
    };
}

export function slotStore(record: AllocatedRecord, context: EvaluationContext): SlotStore | undefined {
    if (isFresh(record, context) || !record.mutable) {
        return recordStore(record);
    }
    return trustsAllocation(record.allocation, context) ? journalStore(record, context) : undefined;
}

export function ownEntriesOf(record: AllocatedRecord, context: EvaluationContext): SlotEntries | undefined {
    return slotStore(record, context)?.ownEntries();
}

export function arrayLengthOf(store: SlotStore): number | undefined {
    const length = store.ownSlot('length')?.value;
    return length !== undefined && isPrimitiveResult(length) ? Number(length.value) : undefined;
}

export function knownArrayLength(array: AbstractValue, context: EvaluationContext): number | undefined {
    const record = objectOfResult(array);
    const store = record === undefined ? undefined : slotStore(record, context);
    const length = store === undefined ? undefined : arrayLengthOf(store);
    return record?.prototype === 'array' ? length : undefined;
}

export function storeOf(target: AbstractValue, context: EvaluationContext): SlotStore | undefined {
    const object = objectOfResult(target);
    return object === undefined ? undefined : slotStore(object, context);
}
