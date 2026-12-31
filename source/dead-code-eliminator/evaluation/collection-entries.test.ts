import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createArrayRecord, createCollectionRecord, createFixedRecord } from './allocated-record.ts';
import { dataSlot } from './abstract-value.ts';

suite('collection entries', function () {
    test('lists the entries of a collection in insertion order, including deleted ones', function () {
        const collection = createCollectionRecord({}, 'Map');
        collection.defineEntry('first', { value: 1 });
        collection.defineEntry('second', undefined);

        assert.deepStrictEqual(collection.collectionEntries(), [ [ 'first', { value: 1 } ], [ 'second', undefined ] ]);
    });

    test('lists no entries for arrays and fixed records', function () {
        const array = createArrayRecord({}, [ { value: 1 } ]);
        const fixed = createFixedRecord(function () {
            return dataSlot({ value: 1 });
        }, function () {
            return [];
        });

        assert.deepStrictEqual([ array.collectionEntries(), fixed.collectionEntries() ], [ [], [] ]);
    });
});
