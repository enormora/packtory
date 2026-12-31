import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    changedJournal,
    holdsIn,
    identifier,
    preexisting,
    fresh,
    recordWithValue,
    recorded,
    replay,
    writtenFirstAfter,
    type JournalAction
} from '../../test-libraries/journal-recording-fixtures.ts';
import { isRecordKey, dataSlot, type AllocatedRecord } from './abstract-value.ts';
import { writableBinding } from './evaluation-context.ts';
import type { JournalOperation } from './journal-operation.ts';
import { checksHold, clonedOperation, dependencyChecks } from './journal-replay.ts';
import { createCollectionRecord, createOrdinaryRecord } from './allocated-record.ts';
import { createStateJournal } from './journal-creation.ts';
import { createValueCloning } from './value-cloning.ts';

suite('journal replay', function () {
    suite('dependency validation', function () {
        test('holds while the journal still shows the recorded state', function () {
            const record = recordWithValue({ value: 1 });
            const collection = createCollectionRecord(preexisting, 'Map');
            const cell = writableBinding({ value: 1 }, preexisting);
            const recorder = recorded([
                function (recording) {
                    return recording.journal.ownSlot(record, 'value');
                },
                function (recording) {
                    return recording.journal.ownSlot(record, 'missing');
                },
                function (recording) {
                    return recording.journal.hasOwnSlot(record, 'missing');
                },
                function (recording) {
                    return recording.journal.ownEntries(record);
                },
                function (recording) {
                    return recording.journal.entry(collection, 'key');
                },
                function (recording) {
                    return recording.journal.cell(cell).value;
                }
            ]);

            assert.strictEqual(holdsIn(createStateJournal())(recorder.operations()), true);
        });

        test('fails after a changed slot, an added slot, a changed entry or an assigned cell', function () {
            const record = recordWithValue({ value: 1 });
            const collection = createCollectionRecord(preexisting, 'Map');
            const cell = writableBinding({ value: 1 }, preexisting);
            const reads: readonly JournalAction[] = [
                function (recording) {
                    return recording.journal.ownSlot(record, 'value');
                },
                function (recording) {
                    return recording.journal.hasOwnSlot(record, 'missing');
                },
                function (recording) {
                    return recording.journal.entry(collection, 'key');
                },
                function (recording) {
                    return recording.journal.cell(cell).value;
                }
            ];
            const journal = changedJournal(record, collection, cell);

            assert.deepStrictEqual(
                reads.map(function (read) {
                    return holdsIn(journal)(recorded([ read ]).operations());
                }),
                [
                    false,
                    false,
                    false,
                    false
                ]
            );
        });

        test('compares enumerated keys in order before their slots', function () {
            const record = recordWithValue({ value: 1 });
            record.defineSlot('other', dataSlot({ value: 2 }));
            const enumerations = [
                [ [ 'other', dataSlot({ value: 2 }) ], [ 'value', dataSlot({ value: 1 }) ] ],
                [ [ 'different', dataSlot({ value: 1 }) ], [ 'other', dataSlot({ value: 2 }) ] ],
                [ [ 'value', dataSlot({ value: 1 }) ] ],
                [ [ 'value', dataSlot({ value: 1 }) ], [ 'other', dataSlot({ value: 3 }) ] ],
                [ [ 'value', dataSlot({ value: 1 }) ], [ 'other', dataSlot({ value: 2 }) ] ]
            ] as const;

            assert.deepStrictEqual(
                enumerations.map(function (entries) {
                    return holdsIn(createStateJournal())([ {
                        kind: 'enumeration',
                        record,
                        entries,
                        dependency: true
                    } ]);
                }),
                [ false, false, false, false, true ]
            );
        });

        test('compares missing slots and missing enumerations', function () {
            const record = recordWithValue({ value: 1 });
            const unlisted: AllocatedRecord = {
                ...record,
                ownEntries() {
                    return undefined;
                }
            };
            const operations: readonly JournalOperation[] = [
                { kind: 'enumeration', record: unlisted, entries: undefined, dependency: true },
                { kind: 'enumeration-peek', record, entries: undefined, dependency: true },
                { kind: 'enumeration-peek', record: unlisted, entries: [], dependency: true },
                { kind: 'slot-peek', record, key: 'missing', slot: dataSlot({ value: 1 }), dependency: true }
            ];

            assert.deepStrictEqual(
                operations.map(function (operation) {
                    return holdsIn(createStateJournal())([ operation ]);
                }),
                [
                    true,
                    false,
                    false,
                    false
                ]
            );
        });

        test('fails when a trust decision or constant read differs', function () {
            const read = identifier();
            const operations: readonly JournalOperation[] = [
                { kind: 'trust', allocation: preexisting, trusted: true, dependency: true },
                { kind: 'constant', identifier: read, value: { value: 1 }, dependency: true }
            ];
            const differing = {
                journal: createStateJournal(),
                trust() {
                    return false;
                },
                readConstant() {
                    return { value: 2 };
                }
            };
            const agreeing = {
                journal: createStateJournal(),
                trust() {
                    return true;
                },
                readConstant() {
                    return { value: 1 };
                }
            };

            assert.deepStrictEqual(
                operations.map(function (operation) {
                    return checksHold(dependencyChecks([ operation ]), differing);
                }),
                [
                    false,
                    false
                ]
            );
            assert.strictEqual(checksHold(dependencyChecks(operations), agreeing), true);
        });

        test('ignores writes and the reads that follow them', function () {
            const record = recordWithValue({ value: 1 });
            const collection = createCollectionRecord(preexisting, 'Map');
            const cell = writableBinding({ value: 1 }, preexisting);
            const recorder = recorded([
                function (recording) {
                    return recording.journal.defineSlot(record, 'value', dataSlot({ value: 2 }));
                },
                function (recording) {
                    return recording.journal.ownSlot(record, 'value');
                },
                function (recording) {
                    return recording.journal.defineEntry(collection, 'key', { value: 1 });
                },
                function (recording) {
                    recording.journal.noteFillGuard(collection, 'key', undefined);
                },
                function (recording) {
                    return recording.journal.cell(cell).assign?.({ value: 2 });
                }
            ]);

            assert.strictEqual(holdsIn(changedJournal(record, collection, cell))(recorder.operations()), true);
        });
    });

    suite('replay', function () {
        test('clones the values that writes store and keeps reads unchanged', function () {
            const record = createOrdinaryRecord(preexisting, null);
            const owned = createOrdinaryRecord(fresh, null);
            const cell = writableBinding({ value: 1 }, preexisting);
            const cloning = createValueCloning(fresh, {}, []);
            const read: JournalOperation = {
                kind: 'slot-read',
                record,
                key: 'value',
                slot: undefined,
                dependency: true
            };
            const operations: readonly JournalOperation[] = [
                { kind: 'slot-write', record, key: 'value', slot: dataSlot({ value: owned }) },
                { kind: 'entry-write', record, key: owned, value: { value: owned } },
                { kind: 'entry-write', record, key: 'deleted', value: undefined },
                { kind: 'fill-guard', record: owned, key: owned, guard: undefined },
                { kind: 'cell-write', cell, value: { value: owned } },
                read
            ];
            const clone = cloning.key(owned);
            assert.ok(isRecordKey(clone));

            assert.deepStrictEqual(
                operations.map(function (operation) {
                    return clonedOperation(operation, cloning);
                }),
                [
                    { kind: 'slot-write', record, key: 'value', slot: dataSlot({ value: clone }) },
                    { kind: 'entry-write', record, key: clone, value: { value: clone } },
                    { kind: 'entry-write', record, key: 'deleted', value: undefined },
                    { kind: 'fill-guard', record: clone, key: clone, guard: undefined },
                    { kind: 'cell-write', cell, value: { value: clone } },
                    read
                ]
            );
        });

        test('applies writes, fill guards and cell assignments to the journal', function () {
            const record = createOrdinaryRecord(preexisting, null);
            const collection = createCollectionRecord(preexisting, 'Set');
            const cell = writableBinding({ value: 1 }, preexisting);
            const journal = createStateJournal();
            const operations: readonly JournalOperation[] = [
                { kind: 'slot-write', record, key: 'value', slot: dataSlot({ value: 2 }) },
                { kind: 'entry-write', record: collection, key: 'key', value: { value: 3 } },
                { kind: 'fill-guard', record: collection, key: 'key', guard: undefined },
                { kind: 'cell-write', cell, value: { value: 4 } },
                { kind: 'trust', allocation: preexisting, trusted: true, dependency: true }
            ];
            for (const operation of operations) {
                replay(operation, journal);
            }
            const replayed = [
                journal.ownSlot(record, 'value')?.value,
                journal.entry(collection, 'key'),
                journal.cell(cell).value
            ];

            assert.deepStrictEqual(replayed, [ { value: 2 }, { value: 3 }, { value: 4 } ]);
            assert.deepStrictEqual(journal.changes().entryAdditions, [ { collection, key: 'key', guard: undefined } ]);
        });

        test('replays the guard of a collection entry', function () {
            const collection = createCollectionRecord(preexisting, 'Set');
            const guard = { scope: identifier() };
            const journal = createStateJournal();
            replay({ kind: 'entry-write', record: collection, key: 'key', value: { value: 1 } }, journal);
            replay({ kind: 'fill-guard', record: collection, key: 'key', guard }, journal);

            assert.deepStrictEqual(journal.changes().entryAdditions, [ { collection, key: 'key', guard } ]);
        });

        test('replays the removal of a collection entry', function () {
            const collection = createCollectionRecord(preexisting, 'Set');
            collection.defineEntry('key', { value: 1 });
            const journal = createStateJournal();
            replay({ kind: 'entry-write', record: collection, key: 'key', value: undefined }, journal);

            assert.strictEqual(journal.entry(collection, 'key'), undefined);
        });

        const orderings: readonly (readonly [string, (record: AllocatedRecord) => JournalOperation, boolean])[] = [
            [
                'an unrelated slot read',
                function (record) {
                    return { kind: 'slot-read', record, key: 'other', slot: undefined, dependency: true };
                },
                false
            ],
            [
                'a presence test',
                function (record) {
                    return { kind: 'presence', record, key: 'other', present: false, dependency: true };
                },
                false
            ],
            [ 'an enumeration', function (record) {
                return { kind: 'enumeration', record, entries: [], dependency: true };
            }, false ],
            [
                'a peek',
                function (record) {
                    return { kind: 'slot-peek', record, key: 'other', slot: undefined, dependency: true };
                },
                true
            ],
            [
                'an enumeration peek',
                function (record) {
                    return { kind: 'enumeration-peek', record, entries: [], dependency: true };
                },
                true
            ]
        ];
        for (const [ name, between, writtenFirst ] of orderings) {
            test(`replays ${name} into the access order`, function () {
                assert.deepStrictEqual(writtenFirstAfter(between), [ writtenFirst ]);
            });
        }
    });
});
