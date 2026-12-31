import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { Node as TypeScriptMorphNodeType } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { dataSlot, type AbstractValue, type AllocatedRecord } from './abstract-value.ts';
import { createCollectionRecord, createOrdinaryRecord } from './allocated-record.ts';
import { createLocalScope, writableBinding } from './evaluation-context.ts';
import { createStateJournal } from './journal-creation.ts';
import type { StateJournal } from './state-journal.ts';
import { changesAreUnobservable } from './unobservable-change.ts';

const persistent = {};
const temporary = {};

function installedPrototype(): AllocatedRecord {
    const prototype = createOrdinaryRecord(persistent, 'object');
    createOrdinaryRecord(persistent, 'function').defineSlot('prototype', dataSlot({ value: prototype }));
    return prototype;
}

function fillingScope(extra: string): TypeScriptMorphNodeType {
    return createProject()
        .createSourceFile('/project/node_modules/color-lib/index.js', `function init() {}\n${extra}`)
        .getFunctionOrThrow('init');
}

function addGuardedEntry(journal: StateJournal, extra: string): void {
    const collection = createCollectionRecord(persistent, 'WeakSet');
    const key = createOrdinaryRecord(persistent, null);
    journal.defineEntry(collection, key, { value: true });
    journal.noteFillGuard(collection, key, { scope: fillingScope(extra) });
}

function addUnguardedEntry(journal: StateJournal): void {
    journal.defineEntry(createCollectionRecord(persistent, 'Set'), 'key', { value: true });
}

function changeTrackingBinding(journal: StateJournal, value: AbstractValue): void {
    const source = createProject().createSourceFile('index.js', 'let tracked;');
    const cell = writableBinding({ value: undefined }, persistent);
    createLocalScope(new Map()).set(source.getVariableDeclarationOrThrow('tracked'), cell);
    const reference = journal.cell(cell);
    reference.assign?.(value);
}

suite('unobservable changes', function () {
    for (
        const [ name, change ] of [
            [ 'no change', function () {
                return undefined;
            } ],
            [ 'a guarded entry', function (journal: StateJournal) {
                addGuardedEntry(journal, '');
            } ],
            [ 'a guarded fill of an installed prototype', function (journal: StateJournal) {
                addGuardedEntry(journal, '');
                journal.defineSlot(installedPrototype(), 'read', dataSlot({ value: 1 }));
            } ],
            [ 'a fresh object in a tracking binding', function (journal: StateJournal) {
                changeTrackingBinding(journal, { value: createOrdinaryRecord(temporary, null) });
            } ]
        ] as const
    ) {
        test(`hides ${name}`, function () {
            const journal = createStateJournal();
            change(journal);
            assert.strictEqual(changesAreUnobservable(journal, temporary), true);
        });
    }

    for (
        const [ name, change ] of [
            [ 'a changed slot', function (journal: StateJournal) {
                const record = createOrdinaryRecord(persistent, null);
                record.defineSlot('read', dataSlot({ value: 1 }));
                journal.defineSlot(record, 'read', dataSlot({ value: 2 }));
            } ],
            [ 'an unguarded entry', addUnguardedEntry ],
            [ 'an unguarded entry next to a guarded one', function (journal: StateJournal) {
                addGuardedEntry(journal, '');
                addUnguardedEntry(journal);
            } ],
            [ 'a guarded entry while a prototype is exposed', function (journal: StateJournal) {
                addGuardedEntry(journal, 'export const proto = init.prototype;');
            } ],
            [ 'a fill without any guard', function (journal: StateJournal) {
                journal.defineSlot(installedPrototype(), 'read', dataSlot({ value: 1 }));
            } ],
            [ 'a fill of an object that is not a prototype', function (journal: StateJournal) {
                addGuardedEntry(journal, '');
                journal.defineSlot(createOrdinaryRecord(persistent, null), 'read', dataSlot({ value: 1 }));
            } ],
            [ 'a fill of a slot that was read before', function (journal: StateJournal) {
                const prototype = installedPrototype();
                addGuardedEntry(journal, '');
                journal.ownSlot(prototype, 'read');
                journal.ownSlot(prototype, 'other');
                journal.defineSlot(prototype, 'read', dataSlot({ value: 1 }));
            } ],
            [ 'a primitive in a tracking binding', function (journal: StateJournal) {
                changeTrackingBinding(journal, { value: 1 });
            } ]
        ] as const
    ) {
        test(`observes ${name}`, function () {
            const journal = createStateJournal();
            change(journal);
            assert.strictEqual(changesAreUnobservable(journal, temporary), false);
        });
    }
});
