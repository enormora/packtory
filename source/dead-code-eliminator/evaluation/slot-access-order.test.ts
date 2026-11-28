import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { AllocatedRecord } from './abstract-value.ts';
import { createOrdinaryRecord } from './object-model.ts';
import { createSlotAccessOrder, type SlotAccessOrder } from './slot-access-order.ts';

const first = createOrdinaryRecord({}, null);
const second = createOrdinaryRecord({}, null);

type EnumerationAccess = readonly ['enumerate', AllocatedRecord];

type KeyAccess = readonly ['read' | 'write', AllocatedRecord, string];

type Access = EnumerationAccess | KeyAccess;

function orderAfter(accesses: readonly Access[]): SlotAccessOrder {
    const order = createSlotAccessOrder();
    for (const access of accesses) {
        if (access[0] === 'enumerate') {
            order.enumerate(access[1]);
        } else {
            order[access[0]](access[1], access[2]);
        }
    }
    return order;
}

suite('slot access order', function () {
    for (
        const [ name, accesses, expected ] of [
            [ 'a write without a read', [ [ 'write', first, 'a' ] ], true ],
            [ 'a read right before the write', [ [ 'read', first, 'a' ], [ 'write', first, 'a' ] ], true ],
            [
                'a read separated by another read',
                [ [ 'read', first, 'a' ], [ 'read', first, 'b' ], [ 'write', first, 'a' ] ],
                false
            ],
            [
                'a read separated by another write',
                [ [ 'read', first, 'a' ], [ 'write', first, 'b' ], [ 'write', first, 'a' ] ],
                false
            ],
            [ 'a read of the same key on another object', [ [ 'read', second, 'a' ], [ 'write', first, 'a' ] ], true ],
            [ 'an enumeration before the write', [ [ 'enumerate', first ], [ 'write', first, 'a' ] ], false ],
            [ 'an enumeration of another object', [ [ 'enumerate', second ], [ 'write', first, 'a' ] ], true ],
            [
                'reads after the first write',
                [ [ 'write', first, 'a' ], [ 'read', first, 'a' ], [ 'read', first, 'b' ] ],
                true
            ],
            [ 'no access', [], false ]
        ] as const
    ) {
        test(`decides whether a slot is written first after ${name}`, function () {
            assert.strictEqual(orderAfter(accesses).writtenFirst(first, 'a'), expected);
        });
    }

    test('settles a pending read of one object when another object is written', function () {
        const order = orderAfter([ [ 'read', first, 'a' ], [ 'write', second, 'a' ], [ 'write', first, 'a' ] ]);
        assert.deepStrictEqual([ order.writtenFirst(first, 'a'), order.writtenFirst(second, 'a') ], [ false, true ]);
    });
});
