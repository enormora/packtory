import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import { dataSlot } from './abstract-value.ts';
import { createFixedRecord, createOrdinaryRecord, wasInstalledAsPrototype } from './allocated-record.ts';

suite('allocated records', function () {
    test('lists array index keys first in ascending order', function () {
        const record = createOrdinaryRecord({}, null);
        for (const key of [ 'b', '2', '01', '4294967295', 'a', '10', '1a', '4294967294', '1' ]) {
            record.defineSlot(key, dataSlot({ value: key }));
        }
        assert.deepStrictEqual(
            record.ownEntries()?.map(function ([ key ]) {
                return key;
            }),
            [ '1', '2', '10', '4294967294', 'b', '01', '4294967295', 'a', '1a' ]
        );
    });

    for (
        const [ name, owner, key, expected ] of [
            [ 'the prototype of a function', 'function', 'prototype', true ],
            [ 'another slot of a function', 'function', 'registry', false ],
            [ 'the prototype key of a plain object', 'object', 'prototype', false ]
        ] as const
    ) {
        test(`decides whether an object stored in ${name} is an installed prototype`, function () {
            const stored = createOrdinaryRecord({}, 'object');
            createOrdinaryRecord({}, owner).defineSlot(key, dataSlot({ value: stored }));
            assert.strictEqual(wasInstalledAsPrototype(stored), expected);
        });
    }

    test('copies a fixed object as itself', function () {
        const slot = dataSlot({ value: 1 });
        const fixed = createFixedRecord(constant(slot), constant([]));
        assert.strictEqual(fixed.copy(), fixed);
    });

    test('holds no collection entries in a fixed object', function () {
        const slot = dataSlot({ value: 1 });
        const fixed = createFixedRecord(constant(slot), constant([]));
        assert.deepStrictEqual(
            [ fixed.collection, fixed.defineEntry('key', { value: 1 }), fixed.entry('key') ],
            [ undefined, false, undefined ]
        );
    });
});
