import { isDefined } from 'remeda';
import type { Allocation } from './abstract-value.ts';
import { cellChangeIsUnobservable } from './identity-tracking-binding.ts';
import { wasInstalledAsPrototype } from './allocated-record.ts';
import type { StateJournal } from './state-journal.ts';
import { prototypesStayPrivate } from './prototype-exposure.ts';

export function changesAreUnobservable(journal: StateJournal, allocation: Allocation): boolean {
    const { altersExistingState, cellChanges, slotAdditions, entryAdditions } = journal.changes();
    const guards = entryAdditions.map(function ({ guard }) {
        return guard;
    });
    const scopes = guards.filter(isDefined).map(function ({ scope }) {
        return scope;
    });
    const fills = [ ...slotAdditions, ...entryAdditions ];
    const fillsStayPrivate = fills.length === 0 || guards.every(isDefined) && prototypesStayPrivate(scopes);
    const slotsAreInstalledFirst = slotAdditions.every(function ({ record, writtenFirst }) {
        return writtenFirst && wasInstalledAsPrototype(record);
    });
    const cellsStayUnobservable = cellChanges.every(function (change) {
        return cellChangeIsUnobservable(change, allocation);
    });
    return !altersExistingState && fillsStayPrivate && slotsAreInstalledFirst && cellsStayUnobservable;
}
