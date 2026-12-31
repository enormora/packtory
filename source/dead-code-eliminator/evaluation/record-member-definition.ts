import type { Node as TypeScriptMorphNodeType } from 'ts-morph';
import {
    isPrimitiveResult,
    objectOfResult,
    accessorSlot,
    dataSlot,
    type AbstractValue,
    type AccessorSlot,
    type AllocatedRecord
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { readProperty } from './object-model.ts';
import { ownEntriesOf } from './slot-store.ts';
import type { AccessorEntry, MemberEntry } from './record-entries.ts';

function copyEnumerableSlots(
    record: AllocatedRecord,
    source: AbstractValue,
    site: TypeScriptMorphNodeType,
    context: EvaluationContext
): boolean {
    const object = objectOfResult(source);
    return (object === undefined ? undefined : ownEntriesOf(object, context))?.every(function ([ key, slot ]) {
        if (!slot.enumerable) {
            return true;
        }
        const value = readProperty(source, key, site, context);
        return value !== undefined && record.defineSlot(key, dataSlot(value));
    }) === true;
}

function spreadCopy(
    record: AllocatedRecord,
    source: AbstractValue,
    site: TypeScriptMorphNodeType,
    context: EvaluationContext
): boolean {
    if (isPrimitiveResult(source)) {
        return typeof source.value !== 'string' || source.value === '';
    }
    return copyEnumerableSlots(record, source, site, context);
}

function mergedAccessorSlot(record: AllocatedRecord, entry: AccessorEntry): AccessorSlot {
    const existing = record.ownSlot(entry.key);
    return accessorSlot(
        entry.kind === 'getter' ? entry.value : existing?.getter,
        entry.kind === 'setter' ? entry.value : existing?.setter
    );
}

export function defineMember(
    record: AllocatedRecord,
    entry: MemberEntry,
    site: TypeScriptMorphNodeType,
    context: EvaluationContext
): boolean {
    if (entry.kind === 'spread') {
        return spreadCopy(record, entry.value, site, context);
    }
    if (entry.kind === 'data') {
        return record.defineSlot(entry.key, dataSlot(entry.value));
    }
    return record.defineSlot(entry.key, mergedAccessorSlot(record, entry));
}
