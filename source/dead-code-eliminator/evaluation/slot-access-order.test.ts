import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { AllocatedRecord } from './abstract-value.ts';
import { createOrdinaryRecord } from './object-model.ts';
import { createSlotAccessOrder, type SlotAccessOrder } from './slot-access-order.ts';

type RecordName = 'first' | 'second';

type Records = Readonly<Record<RecordName, AllocatedRecord>>;

type EnumerationAccess = readonly ['enumerate', RecordName];

type PresenceAccess = readonly ['test'];

type ReadAccess = readonly ['read', RecordName, string];

type WriteAccess = readonly ['write', RecordName, string, boolean];

type Access = EnumerationAccess | PresenceAccess | ReadAccess | WriteAccess;

function createRecords(): Records {
    return { first: createOrdinaryRecord({}, null), second: createOrdinaryRecord({}, null) };
}

function orderAfter(records: Records, accesses: readonly Access[]): SlotAccessOrder {
    const order = createSlotAccessOrder();
    for (const access of accesses) {
        if (access[0] === 'test') {
            order.testPresence();
        } else if (access[0] === 'enumerate') {
            order.enumerate(records[access[1]]);
        } else if (access[0] === 'read') {
            order.read(records[access[1]], access[2]);
        } else {
            order.write(records[access[1]], access[2], access[3]);
        }
    }
    return order;
}

suite('slot access order', function () {
    for (
        const [ name, accesses, expected ] of [
            [ 'a write without a read', [ [ 'write', 'first', 'a', true ] ], true ],
            [ 'a read right before the write', [ [ 'read', 'first', 'a' ], [ 'write', 'first', 'a', true ] ], true ],
            [
                'a read separated by another read',
                [ [ 'read', 'first', 'a' ], [ 'read', 'first', 'b' ], [ 'write', 'first', 'a', true ] ],
                false
            ],
            [
                'a read separated by another write',
                [ [ 'read', 'first', 'a' ], [ 'write', 'first', 'b', true ], [ 'write', 'first', 'a', true ] ],
                false
            ],
            [
                'a read of the same key on another object',
                [ [ 'read', 'second', 'a' ], [ 'write', 'first', 'a', true ] ],
                true
            ],
            [ 'an enumeration before the write', [ [ 'enumerate', 'first' ], [ 'write', 'first', 'a', true ] ], false ],
            [
                'an enumeration of another object',
                [ [ 'enumerate', 'second' ], [ 'write', 'first', 'a', true ] ],
                true
            ],
            [
                'an enumeration before a non-enumerable write',
                [ [ 'enumerate', 'first' ], [ 'write', 'first', 'a', false ] ],
                true
            ],
            [
                'reads after the first write',
                [ [ 'write', 'first', 'a', true ], [ 'read', 'first', 'a' ], [ 'read', 'first', 'b' ] ],
                true
            ],
            [ 'no access', [], false ],
            [ 'a presence test before the write', [ [ 'test' ], [ 'write', 'first', 'a', true ] ], true ],
            [
                'a read separated by a presence test',
                [ [ 'read', 'first', 'a' ], [ 'test' ], [ 'write', 'first', 'a', true ] ],
                false
            ],
            [
                'a read separated by an enumeration of another object',
                [ [ 'read', 'first', 'a' ], [ 'enumerate', 'second' ], [ 'write', 'first', 'a', true ] ],
                false
            ],
            [
                'a read separated by a write to an object that was read earlier',
                [
                    [ 'read', 'second', 'a' ],
                    [ 'read', 'first', 'a' ],
                    [ 'write', 'second', 'a', true ],
                    [ 'write', 'first', 'a', true ]
                ],
                false
            ]
        ] as const
    ) {
        test(`decides whether a slot is written first after ${name}`, function () {
            const records = createRecords();
            assert.strictEqual(orderAfter(records, accesses).writtenFirst(records.first, 'a'), expected);
        });
    }

    test('settles a pending read of one object when another object is written', function () {
        const records = createRecords();
        const order = orderAfter(records, [
            [ 'read', 'first', 'a' ],
            [ 'write', 'second', 'a', true ],
            [ 'write', 'first', 'a', true ]
        ]);
        assert.deepStrictEqual(
            [ order.writtenFirst(records.first, 'a'), order.writtenFirst(records.second, 'a') ],
            [ false, true ]
        );
    });
});
