import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { dataSlot, type Allocation } from './abstract-value.ts';
import { createFixedRecord, createOrdinaryRecord } from './allocated-record.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { ownEntriesOf } from './slot-store.ts';

const persistent: Allocation = {};

function trustingContext(): EvaluationContext {
    return {
        ...createBoundedEvaluationContext(0, 100),
        trustsPackageState(allocation) {
            return allocation === persistent;
        }
    };
}

suite('slot store', function () {
    test('lists entries of fresh and persistent objects', function () {
        const slot = dataSlot({ value: 1 });
        const context = trustingContext();
        const fresh = createOrdinaryRecord(context.allocation, null);
        fresh.defineSlot('fresh', slot);
        const shared = createOrdinaryRecord(persistent, null);
        context.journal.defineSlot(shared, 'persistent', slot);
        assert.deepStrictEqual(ownEntriesOf(fresh, context), [ [ 'fresh', slot ] ]);
        assert.deepStrictEqual(ownEntriesOf(shared, context), [ [ 'persistent', slot ] ]);
    });

    test('lists entries of a fixed object but not of an object from an earlier evaluation', function () {
        const slot = dataSlot({ value: 1 });
        const context = trustingContext();
        const fixed = createFixedRecord(constant(slot), constant([ [ 'fixed', slot ] ]));
        const earlier = createOrdinaryRecord({}, null);
        assert.deepStrictEqual(ownEntriesOf(fixed, context), [ [ 'fixed', slot ] ]);
        assert.strictEqual(ownEntriesOf(earlier, context), undefined);
    });
});
