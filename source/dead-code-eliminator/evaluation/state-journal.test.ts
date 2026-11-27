import assert from 'node:assert';
import { suite, test } from 'mocha';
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
            const [ name, base, written, restored ] of [
                [ 'an equal value', dataSlot({ value: 1 }), dataSlot({ value: 1 }), true ],
                [ 'another value', dataSlot({ value: 1 }), dataSlot({ value: 2 }), false ],
                [ 'another kind', dataSlot({ value: 1 }), accessorSlot(getter, undefined), false ],
                [
                    'another writability',
                    dataSlot({ value: 1 }),
                    { ...dataSlot({ value: 1 }), writable: false },
                    false
                ],
                [
                    'another enumerability',
                    dataSlot({ value: 1 }),
                    { ...dataSlot({ value: 1 }), enumerable: false },
                    false
                ],
                [
                    'another configurability',
                    dataSlot({ value: 1 }),
                    { ...dataSlot({ value: 1 }), configurable: false },
                    false
                ],
                [ 'the same accessor', accessorSlot(getter, undefined), accessorSlot(getter, undefined), true ],
                [
                    'another getter',
                    accessorSlot(getter, undefined),
                    accessorSlot({ value: 'other' }, undefined),
                    false
                ],
                [ 'another setter', accessorSlot(getter, undefined), accessorSlot(getter, getter), false ],
                [ 'an added getter', accessorSlot(undefined, undefined), accessorSlot(getter, undefined), false ],
                [ 'a removed getter', accessorSlot(getter, undefined), accessorSlot(undefined, undefined), false ],
                [
                    'an opaque value',
                    dataSlot({ value: 1 }),
                    dataSlot({ value: { opaque: 'value', origin: undefined } }),
                    false
                ]
            ] as const
        ) {
            test(`decides whether a slot rewritten with ${name} is restored`, function () {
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
});
