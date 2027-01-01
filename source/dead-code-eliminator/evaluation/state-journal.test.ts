import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import type { AbstractValue, AllocatedRecord, PropertySlot } from './abstract-value.ts';
import { readOnlyBinding, writableBinding } from './evaluation-context.ts';
import {
    accessorSlot,
    createArrayRecord,
    createCollectionRecord,
    createOrdinaryRecord,
    dataSlot
} from './object-model.ts';
import { createReadOnlyJournal, createStateJournal } from './state-journal.ts';

const persistent = {};

function recordWith(slots: Readonly<Record<string, PropertySlot>>): AllocatedRecord {
    const record = createOrdinaryRecord(persistent, null);
    for (const [ key, slot ] of Object.entries(slots)) {
        record.defineSlot(key, slot);
    }
    return record;
}

suite('state journal', function () {
    suite('slots', function () {
        test('reads a record unchanged until the journal defines a slot', function () {
            const record = recordWith({ value: dataSlot({ value: 1 }) });
            const journal = createStateJournal();
            assert.deepStrictEqual(journal.ownSlot(record, 'value'), dataSlot({ value: 1 }));
            assert.strictEqual(journal.defineSlot(record, 'value', dataSlot({ value: 2 })), true);
            assert.strictEqual(journal.defineSlot(record, 'added', dataSlot({ value: 3 })), true);
            assert.deepStrictEqual(journal.ownSlot(record, 'value'), dataSlot({ value: 2 }));
            assert.deepStrictEqual(journal.ownEntries(record), [
                [ 'value', dataSlot({ value: 2 }) ],
                [ 'added', dataSlot({ value: 3 }) ]
            ]);
            assert.deepStrictEqual(record.ownEntries(), [ [ 'value', dataSlot({ value: 1 }) ] ]);
        });

        test('keeps the slot rules of the record it copies', function () {
            const journal = createStateJournal();
            const array = createArrayRecord(persistent, [ { value: 1 } ]);
            assert.strictEqual(journal.defineSlot(array, 'named', dataSlot({ value: 2 })), false);
            assert.strictEqual(journal.isRestored(), true);
            assert.strictEqual(journal.defineSlot(array, '1', dataSlot({ value: 2 })), true);
            assert.deepStrictEqual(
                [
                    journal.ownSlot(array, '1'),
                    journal.ownSlot(array, 'length')?.value,
                    array.ownSlot('length')?.value
                ],
                [ dataSlot({ value: 2 }), { value: 2 }, { value: 1 } ]
            );
            assert.strictEqual(journal.isRestored(), false);
        });

        const getter: AbstractValue = { value: 'getter' };
        for (
            const [ name, slots, restored ] of [
                [ 'an equal value', function () {
                    return [ dataSlot({ value: 1 }), dataSlot({ value: 1 }) ] as const;
                }, true ],
                [ 'another value', function () {
                    return [ dataSlot({ value: 1 }), dataSlot({ value: 2 }) ] as const;
                }, false ],
                [ 'another kind', function () {
                    return [ dataSlot({ value: 1 }), accessorSlot(getter, undefined) ] as const;
                }, false ],
                [
                    'another writability',
                    function () {
                        return [ dataSlot({ value: 1 }), { ...dataSlot({ value: 1 }), writable: false } ] as const;
                    },
                    false
                ],
                [
                    'another enumerability',
                    function () {
                        return [ dataSlot({ value: 1 }), { ...dataSlot({ value: 1 }), enumerable: false } ] as const;
                    },
                    false
                ],
                [
                    'another configurability',
                    function () {
                        return [ dataSlot({ value: 1 }), { ...dataSlot({ value: 1 }), configurable: false } ] as const;
                    },
                    false
                ],
                [
                    'the same accessor',
                    function () {
                        return [ accessorSlot(getter, undefined), accessorSlot(getter, undefined) ] as const;
                    },
                    true
                ],
                [
                    'another getter',
                    function () {
                        return [
                            accessorSlot(getter, undefined),
                            accessorSlot({ value: 'other' }, undefined)
                        ] as const;
                    },
                    false
                ],
                [ 'another setter', function () {
                    return [ accessorSlot(getter, undefined), accessorSlot(getter, getter) ] as const;
                }, false ],
                [
                    'an added getter',
                    function () {
                        return [ accessorSlot(undefined, undefined), accessorSlot(getter, undefined) ] as const;
                    },
                    false
                ],
                [
                    'a removed getter',
                    function () {
                        return [ accessorSlot(getter, undefined), accessorSlot(undefined, undefined) ] as const;
                    },
                    false
                ],
                [
                    'an opaque value',
                    function () {
                        return [
                            dataSlot({ value: 1 }),
                            dataSlot({ value: { opaque: 'value', origin: undefined } })
                        ] as const;
                    },
                    false
                ]
            ] as const
        ) {
            test(`decides whether a slot rewritten with ${name} is restored`, function () {
                const [ base, written ] = slots();
                const record = recordWith({ value: base });
                const journal = createStateJournal();
                journal.defineSlot(record, 'value', written);
                assert.strictEqual(journal.isRestored(), restored);
            });
        }

        test('requires every rewritten slot to be restored', function () {
            const record = recordWith({ first: dataSlot({ value: 1 }), second: dataSlot({ value: 2 }) });
            const journal = createStateJournal();
            journal.defineSlot(record, 'first', dataSlot({ value: 1 }));
            journal.defineSlot(record, 'second', dataSlot({ value: 3 }));
            assert.strictEqual(journal.isRestored(), false);
        });

        test('treats an added slot as a change', function () {
            const record = recordWith({});
            const journal = createStateJournal();
            assert.strictEqual(journal.isRestored(), true);
            journal.defineSlot(record, 'added', dataSlot({ value: 1 }));
            assert.strictEqual(journal.isRestored(), false);
        });

        test('reads through a read-only journal without recording writes', function () {
            const record = recordWith({ value: dataSlot({ value: 1 }) });
            const binding = writableBinding({ value: 1 }, persistent);
            const journal = createStateJournal();
            journal.defineSlot(record, 'value', dataSlot({ value: 2 }));
            const readOnly = createReadOnlyJournal(journal);
            assert.deepStrictEqual(
                [ readOnly.ownSlot(record, 'value'), readOnly.ownEntries(record), readOnly.cell(binding).value ],
                [ dataSlot({ value: 2 }), [ [ 'value', dataSlot({ value: 2 }) ] ], { value: 1 } ]
            );
            assert.deepStrictEqual(
                [
                    readOnly.defineSlot(record, 'value', dataSlot({ value: 1 })),
                    readOnly.cell(binding).assign,
                    readOnly.isRestored()
                ],
                [ false, undefined, false ]
            );
        });
    });

    suite('binding cells', function () {
        test('journals binding assignments and compares them with the binding value', function () {
            const binding = writableBinding({ value: 1 }, persistent);
            const journal = createStateJournal();
            const reference = journal.cell(binding);
            assert.deepStrictEqual(reference.value, { value: 1 });
            assert.deepStrictEqual(reference.assign?.({ value: 2 }), { value: 2 });
            assert.deepStrictEqual(journal.cell(binding).value, { value: 2 });
            assert.deepStrictEqual(binding.value, { value: 1 });
            assert.strictEqual(journal.isRestored(), false);
            reference.assign({ value: 1 });
            assert.strictEqual(journal.isRestored(), true);
        });

        test('refuses assignments to a constant binding', function () {
            const binding = readOnlyBinding({ value: 1 }, persistent);
            const journal = createStateJournal();
            assert.strictEqual(journal.cell(binding).assign, undefined);
            assert.deepStrictEqual(journal.cell(binding).value, { value: 1 });
        });
    });

    suite('collection entries', function () {
        test('records collection entries on a copy', function () {
            const collection = createCollectionRecord(persistent, 'Map');
            collection.defineEntry('kept', { value: 1 });
            const journal = createStateJournal();
            assert.strictEqual(journal.defineEntry(collection, 'added', { value: 2 }), true);
            assert.deepStrictEqual(
                [ journal.entry(collection, 'kept'), journal.entry(collection, 'added'), collection.entry('added') ],
                [ { value: 1 }, { value: 2 }, undefined ]
            );
            assert.strictEqual(journal.isRestored(), false);
            journal.defineEntry(collection, 'added', undefined);
            assert.strictEqual(journal.isRestored(), true);
        });

        test('decides whether a rewritten collection entry is restored', function () {
            const collection = createCollectionRecord(persistent, 'Map');
            collection.defineEntry('kept', { value: 1 });
            const journal = createStateJournal();
            journal.defineEntry(collection, 'kept', { value: 1 });
            assert.strictEqual(journal.isRestored(), true);
            journal.defineEntry(collection, 'added', { value: 2 });
            assert.strictEqual(journal.isRestored(), false);
        });

        test('refuses entries on records that are not collections', function () {
            const journal = createStateJournal();
            const record = recordWith({});
            assert.strictEqual(journal.defineEntry(record, 'key', { value: 1 }), false);
            assert.strictEqual(journal.entry(record, 'key'), undefined);
            assert.strictEqual(journal.isRestored(), true);
        });

        test('does not repeat committed slots in a later commit', function () {
            const record = recordWith({});
            const journal = createStateJournal();
            journal.defineSlot(record, 'value', dataSlot({ value: 1 }));
            journal.commit(record);
            record.defineSlot('value', dataSlot({ value: 2 }));
            journal.commit(record);
            assert.deepStrictEqual(record.ownSlot('value'), dataSlot({ value: 2 }));
        });

        test('does not repeat committed entries in a later commit', function () {
            const collection = createCollectionRecord(persistent, 'Map');
            const journal = createStateJournal();
            journal.defineEntry(collection, 'key', { value: 1 });
            journal.commit(collection);
            collection.defineEntry('key', { value: 2 });
            journal.commit(collection);
            assert.deepStrictEqual(collection.entry('key'), { value: 2 });
        });

        test('commits recorded collection entries', function () {
            const collection = createCollectionRecord(persistent, 'Set');
            collection.defineEntry('removed', { value: 'removed' });
            const journal = createStateJournal();
            journal.defineEntry(collection, 'added', { value: 'added' });
            journal.defineEntry(collection, 'removed', undefined);
            journal.commit(collection);
            assert.deepStrictEqual(
                [ collection.entry('added'), collection.entry('removed'), journal.isRestored() ],
                [ { value: 'added' }, undefined, true ]
            );
        });

        test('reads collection entries through a read-only journal without recording writes', function () {
            const collection = createCollectionRecord(persistent, 'Set');
            const journal = createStateJournal();
            journal.defineEntry(collection, 'added', { value: 'added' });
            const readOnly = createReadOnlyJournal(journal);
            assert.deepStrictEqual(
                [ readOnly.entry(collection, 'added'), readOnly.defineEntry(collection, 'other', { value: 1 }) ],
                [ { value: 'added' }, false ]
            );
            assert.strictEqual(journal.entry(collection, 'other'), undefined);
        });
    });

    suite('changes', function () {
        test('reports an overwritten slot as a change to existing state', function () {
            const record = recordWith({ value: dataSlot({ value: 1 }) });
            const journal = createStateJournal();
            journal.defineSlot(record, 'value', dataSlot({ value: 2 }));
            assert.deepStrictEqual(journal.changes(), {
                altersExistingState: true,
                cellChanges: [],
                slotAdditions: [],
                entryAdditions: []
            });
        });

        test('reports an added slot and whether it was written before being read', function () {
            const record = recordWith({});
            const journal = createStateJournal();
            journal.defineSlot(record, 'added', dataSlot({ value: 1 }));
            journal.ownSlot(record, 'read');
            journal.ownSlot(record, 'other');
            journal.defineSlot(record, 'read', dataSlot({ value: 2 }));
            assert.deepStrictEqual(journal.changes(), {
                altersExistingState: false,
                cellChanges: [],
                slotAdditions: [
                    { record, key: 'added', writtenFirst: true },
                    { record, key: 'read', writtenFirst: false }
                ],
                entryAdditions: []
            });
        });

        test('reports an added entry with its noted guard', function () {
            const collection = createCollectionRecord(persistent, 'Set');
            const guard = { scope: createProject().createSourceFile('guard.js', '') };
            const journal = createStateJournal();
            journal.defineEntry(collection, 'guarded', { value: 'guarded' });
            journal.defineEntry(collection, 'plain', { value: 'plain' });
            journal.noteFillGuard(collection, 'guarded', guard);
            assert.deepStrictEqual(journal.changes(), {
                altersExistingState: false,
                cellChanges: [],
                slotAdditions: [],
                entryAdditions: [
                    { collection, key: 'guarded', guard },
                    { collection, key: 'plain', guard: undefined }
                ]
            });
        });

        for (
            const [ name, change ] of [
                [ 'a replaced entry', { value: 2 } ],
                [ 'a removed entry', undefined ]
            ] as const
        ) {
            test(`reports ${name} as a change to existing state`, function () {
                const collection = createCollectionRecord(persistent, 'Map');
                collection.defineEntry('kept', { value: 1 });
                const journal = createStateJournal();
                journal.defineEntry(collection, 'kept', change);
                assert.deepStrictEqual(journal.changes(), {
                    altersExistingState: true,
                    cellChanges: [],
                    slotAdditions: [],
                    entryAdditions: []
                });
            });
        }

        test('reports a changed binding with its new value', function () {
            const journal = createStateJournal();
            const cell = writableBinding({ value: 1 }, persistent);
            const restored = writableBinding({ value: 1 }, persistent);
            journal.cell(cell).assign?.({ value: 2 });
            journal.cell(restored).assign?.({ value: 1 });
            assert.deepStrictEqual(journal.changes(), {
                altersExistingState: false,
                cellChanges: [ { cell, value: { value: 2 } } ],
                slotAdditions: [],
                entryAdditions: []
            });
            assert.strictEqual(journal.isRestored(), false);
        });

        test('tests the presence of a slot without reading it', function () {
            const record = recordWith({ kept: dataSlot({ value: 1 }) });
            const journal = createStateJournal();
            assert.deepStrictEqual(
                [ journal.hasOwnSlot(record, 'added'), journal.hasOwnSlot(record, 'kept') ],
                [ false, true ]
            );
            journal.defineSlot(record, 'added', dataSlot({ value: 2 }));
            assert.deepStrictEqual(
                [ journal.hasOwnSlot(record, 'added'), record.ownSlot('added'), journal.changes().slotAdditions ],
                [ true, undefined, [ { record, key: 'added', writtenFirst: true } ] ]
            );
        });

        test('notes no guard through a read-only journal', function () {
            const collection = createCollectionRecord(persistent, 'Set');
            const journal = createStateJournal();
            journal.defineEntry(collection, 'key', { value: 'key' });
            const readOnly = createReadOnlyJournal(journal);
            readOnly.noteFillGuard(collection, 'key', { scope: createProject().createSourceFile('guard.js', '') });
            assert.deepStrictEqual(readOnly.changes().entryAdditions, [ { collection, key: 'key', guard: undefined } ]);
        });

        test('reads the record itself after committing it', function () {
            const record = recordWith({});
            const journal = createStateJournal();
            journal.defineSlot(record, 'added', dataSlot({ value: 1 }));
            journal.commit(record);
            record.defineSlot('later', dataSlot({ value: 2 }));
            assert.deepStrictEqual(journal.ownSlot(record, 'later'), dataSlot({ value: 2 }));
        });
    });
});
