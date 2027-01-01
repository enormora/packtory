import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    collectionHolding,
    createRecording,
    flagsOf,
    fresh,
    identifier,
    preexisting,
    recordWithSlot,
    recordWithValue,
    recorded,
    trusting,
    type JournalAction
} from '../../test-libraries/journal-recording-fixtures.ts';
import type { AbstractValue } from './abstract-value.ts';
import { readOnlyBinding, writableBinding } from './evaluation-context.ts';
import { createJournalRecording } from './journal-recording.ts';
import {
    accessorSlot,
    createArrayRecord,
    createCollectionRecord,
    createOrdinaryRecord,
    dataSlot
} from './object-model.ts';
import { createReadOnlyJournal, createStateJournal } from './state-journal.ts';

suite('journal recording', function () {
    suite('recorded operations', function () {
        test('records slot reads as dependencies until the call writes the slot', function () {
            const record = recordWithValue({ value: 1 });
            const reads: readonly JournalAction[] = [
                function (recorder) {
                    return recorder.journal.ownSlot(record, 'value');
                },
                function (recorder) {
                    return recorder.journal.peekSlot(record, 'value');
                },
                function (recorder) {
                    return recorder.journal.hasOwnSlot(record, 'value');
                },
                function (recorder) {
                    return recorder.journal.ownEntries(record);
                },
                function (recorder) {
                    return recorder.journal.peekEntries(record);
                }
            ];
            const write: JournalAction = function (recorder) {
                return recorder.journal.defineSlot(record, 'value', dataSlot({ value: 2 }));
            };
            const kinds = [ 'slot-read', 'slot-peek', 'presence', 'enumeration', 'enumeration-peek' ];

            assert.deepStrictEqual(flagsOf(recorded([ ...reads, write, ...reads ]).operations()), [
                ...kinds.map(function (kind) {
                    return `${kind}:true`;
                }),
                'slot-write',
                ...kinds.map(function (kind) {
                    return `${kind}:false`;
                })
            ]);
        });

        test('keeps reads of other slots of a written record as dependencies', function () {
            const record = recordWithValue({ value: 1 });
            const recorder = recorded([
                function (recording) {
                    return recording.journal.defineSlot(record, 'other', dataSlot({ value: 2 }));
                },
                function (recording) {
                    return recording.journal.ownSlot(record, 'value');
                },
                function (recording) {
                    return recording.journal.hasOwnSlot(record, 'value');
                }
            ]);

            assert.deepStrictEqual(flagsOf(recorder.operations()), [ 'slot-write', 'slot-read:true', 'presence:true' ]);
        });

        test('records entry reads as dependencies until the call writes the entry', function () {
            const collection = createCollectionRecord(preexisting, 'Map');
            const keys = [ 'key', createOrdinaryRecord(fresh, null), createOrdinaryRecord(preexisting, null) ];
            const recorder = recorded([
                ...keys.map(function (key): JournalAction {
                    return function (recording) {
                        return recording.journal.entry(collection, key);
                    };
                }),
                function (recording) {
                    return recording.journal.defineEntry(collection, 'key', { value: 1 });
                },
                function (recording) {
                    return recording.journal.entry(collection, 'key');
                }
            ]);

            assert.deepStrictEqual(flagsOf(recorder.operations()), [
                'entry-read:true',
                'entry-read:false',
                'entry-read:true',
                'entry-write',
                'entry-read:false'
            ]);
            assert.deepStrictEqual(
                [ collection.entry('key'), recorder.journal.entry(collection, 'key') ],
                [ undefined, { value: 1 } ]
            );
        });

        test('offers no assignment for a constant cell', function () {
            const recorder = createRecording();
            const reference = recorder.journal.cell(readOnlyBinding({ value: 1 }, preexisting));
            assert.deepStrictEqual([ reference.value, reference.assign ], [ { value: 1 }, undefined ]);
        });

        test('records cell reads as dependencies until the call assigns the cell', function () {
            const cell = writableBinding({ value: 1 }, preexisting);
            const recorder = createRecording();
            const reference = recorder.journal.cell(cell);
            const before = reference.value;
            const assigned = reference.assign?.({ value: 2 });
            const after = reference.value;

            assert.deepStrictEqual([ before, assigned, after ], [ { value: 1 }, { value: 2 }, { value: 2 } ]);
            assert.deepStrictEqual(flagsOf(recorder.operations()), [
                'cell-read:true',
                'cell-write',
                'cell-read:false'
            ]);
            assert.strictEqual(recorder.isReplayable(), true);
        });

        test('records trust decisions, constant reads and fill guards', function () {
            const collection = createCollectionRecord(preexisting, 'Set');
            const read = identifier();
            const recorder = createJournalRecording({
                journal: createStateJournal(),
                trust() {
                    return false;
                },
                readConstant() {
                    return { value: 3 };
                }
            }, fresh);
            const outcomes = [ recorder.trust(preexisting), recorder.readConstant(read) ];
            recorder.journal.noteFillGuard(collection, 'key', undefined);

            assert.deepStrictEqual(outcomes, [ false, { value: 3 } ]);
            assert.deepStrictEqual(recorder.operations(), [
                { kind: 'trust', allocation: preexisting, trusted: false, dependency: true },
                { kind: 'constant', identifier: read, value: { value: 3 }, dependency: true },
                { kind: 'fill-guard', record: collection, key: 'key', guard: undefined }
            ]);
        });
    });

    suite('recorded journal', function () {
        test('notes a fill guard in the underlying journal', function () {
            const collection = createCollectionRecord(preexisting, 'Set');
            const guard = { scope: identifier() };
            const journal = createStateJournal();
            const recorder = createRecording(journal);
            recorder.journal.defineEntry(collection, 'key', { value: 1 });
            recorder.journal.noteFillGuard(collection, 'key', guard);

            assert.deepStrictEqual(journal.changes().entryAdditions, [ { collection, key: 'key', guard } ]);
        });

        test('commits to the underlying journal', function () {
            const record = createOrdinaryRecord(preexisting, null);
            const recorder = createRecording();
            recorder.journal.defineSlot(record, 'value', dataSlot({ value: 1 }));
            recorder.journal.commit(record);

            assert.deepStrictEqual(record.ownSlot('value'), dataSlot({ value: 1 }));
        });
    });

    suite('replayability', function () {
        test('accepts a call that only reads and writes existing state', function () {
            const record = recordWithValue({ value: 1 });
            const recorder = recorded([
                function (recording) {
                    return recording.journal.ownSlot(record, 'value');
                },
                function (recording) {
                    return recording.journal.defineSlot(record, 'value', dataSlot({ value: 2 }));
                },
                function (recording) {
                    return recording.journal.defineEntry(createCollectionRecord(preexisting, 'Map'), 'key', {
                        value: 1
                    });
                }
            ]);

            assert.strictEqual(recorder.isReplayable(), true);
        });

        test('rejects a call recorded against a journal that refuses writes', function () {
            const readOnly = createReadOnlyJournal(createStateJournal());

            assert.strictEqual(createRecording(readOnly).isReplayable(), false);
        });

        const owned: AbstractValue = { value: createOrdinaryRecord(fresh, null) };
        const shared: AbstractValue = { value: createOrdinaryRecord(preexisting, null) };
        const rejections: readonly (readonly [string, JournalAction])[] = [
            [
                'a refused slot write',
                function (recorder) {
                    return recorder.journal.defineSlot(
                        createArrayRecord(preexisting, []),
                        'named',
                        dataSlot({ value: 1 })
                    );
                }
            ],
            [
                'a refused entry write',
                function (recorder) {
                    return recorder.journal.defineEntry(createOrdinaryRecord(preexisting, null), 'key', { value: 1 });
                }
            ],
            [ 'a query of all journal changes', function (recorder) {
                return recorder.journal.changes();
            } ],
            [ 'a restoration check', function (recorder) {
                return recorder.journal.isRestored();
            } ],
            [ 'a commit', function (recorder) {
                recorder.journal.commit(createOrdinaryRecord(preexisting, null));
            } ],
            [
                'a slot read of a fresh object',
                function (recorder) {
                    return recorder.journal.ownSlot(recordWithValue(owned), 'value');
                }
            ],
            [
                'a getter of a fresh object',
                function (recorder) {
                    return recorder.journal.peekSlot(recordWithSlot(accessorSlot(owned, undefined)), 'value');
                }
            ],
            [
                'a setter of a fresh object',
                function (recorder) {
                    return recorder.journal.ownSlot(recordWithSlot(accessorSlot(undefined, owned)), 'value');
                }
            ],
            [ 'an enumeration of a fresh object', function (recorder) {
                const record = recordWithValue(shared);
                record.defineSlot('owned', dataSlot(owned));
                recorder.journal.ownEntries(record);
            } ],
            [
                'an entry read of a fresh object',
                function (recorder) {
                    return recorder.journal.entry(collectionHolding(owned), 'key');
                }
            ],
            [
                'a cell read of a fresh object',
                function (recorder) {
                    return recorder.journal.cell(writableBinding(owned, preexisting)).value;
                }
            ]
        ];
        for (const [ name, act ] of rejections) {
            test(`rejects a call with ${name}`, function () {
                assert.strictEqual(recorded([ act ]).isReplayable(), false);
            });
        }

        const acceptances: readonly (readonly [string, JournalAction])[] = [
            [
                'a missing slot read',
                function (recorder) {
                    return recorder.journal.ownSlot(createOrdinaryRecord(preexisting, null), 'value');
                }
            ],
            [
                'an enumeration without entries',
                function (recorder) {
                    return recorder.journal.ownEntries({
                        ...createOrdinaryRecord(preexisting, null),
                        ownEntries() {
                            return undefined;
                        }
                    });
                }
            ],
            [
                'an entry read of a shared object',
                function (recorder) {
                    return recorder.journal.entry(collectionHolding(shared), 'key');
                }
            ],
            [
                'a presence test of a fresh object',
                function (recorder) {
                    return recorder.journal.hasOwnSlot(recordWithValue(owned), 'value');
                }
            ],
            [ 'a trust decision', function (recorder) {
                return recorder.trust(fresh);
            } ],
            [ 'a read back of an object it stored itself', function (recorder) {
                const record = recordWithValue({ value: 1 });
                recorder.journal.defineSlot(record, 'value', dataSlot(owned));
                recorder.journal.ownSlot(record, 'value');
            } ]
        ];
        for (const [ name, act ] of acceptances) {
            test(`accepts a call with ${name}`, function () {
                assert.strictEqual(recorded([ act ]).isReplayable(), true);
            });
        }
    });

    test('rejects a call whose constant read returns a fresh object', function () {
        const alternatives: AbstractValue = {
            value: {
                alternatives: [
                    { value: createOrdinaryRecord(preexisting, null) },
                    { value: createOrdinaryRecord(fresh, null) }
                ]
            }
        };
        const recorder = createJournalRecording(
            {
                ...trusting(createStateJournal()),
                readConstant() {
                    return alternatives;
                }
            },
            fresh
        );
        recorder.readConstant(identifier());

        assert.strictEqual(recorder.isReplayable(), false);
    });
});
