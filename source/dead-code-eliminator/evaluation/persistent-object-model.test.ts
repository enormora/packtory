import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import type { SourceFile } from 'ts-morph';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import type { AbstractValue, AllocatedRecord, Allocation, PropertySlot } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import {
    createFixedRecord,
    createOrdinaryRecord,
    dataSlot,
    ownEntriesOf,
    propertyPresence,
    propertyReference,
    readProperty
} from './object-model.ts';

const persistent: Allocation = {};

function site(): SourceFile {
    return createProject().createSourceFile('input.js', 'export {};');
}

function recordWith(slots: Readonly<Record<string, PropertySlot>>): AbstractValue {
    const record = createOrdinaryRecord(persistent, null);
    for (const [ key, slot ] of Object.entries(slots)) {
        record.defineSlot(key, slot);
    }
    return { value: record };
}

function trustingContext(): EvaluationContext {
    return {
        ...createBoundedEvaluationContext(0, 100),
        trustsPackageState(allocation) {
            return allocation === persistent;
        }
    };
}

suite('object model state', function () {
    suite('objects of persistent module state', function () {
        test('reads every slot and records writes without changing the object', function () {
            const context = trustingContext();
            const record = recordWith({ plain: dataSlot({ value: 1 }) });
            assert.deepStrictEqual(readProperty(record, 'plain', site(), context), { value: 1 });
            const reference = propertyReference(record, 'plain', site(), context);
            assert.deepStrictEqual(reference?.assign?.({ value: 2 }), { value: 2 });
            assert.deepStrictEqual(readProperty(record, 'plain', site(), context), { value: 2 });
            assert.deepStrictEqual(readProperty(record, 'plain', site(), trustingContext()), {
                value: 1
            });
            assert.strictEqual(context.journal.isRestored(), false);
        });

        test('tests the presence of slots through the journal', function () {
            const context = trustingContext();
            const record = recordWith({ plain: dataSlot({ value: 1 }) });
            assert.deepStrictEqual(
                [
                    propertyPresence(record, 'plain', site(), context),
                    propertyPresence(record, 'other', site(), context)
                ],
                [ true, false ]
            );
        });

        test('inherits a missing slot from the prototype chain', function () {
            const context = trustingContext();
            const prototype = recordWith({ inherited: dataSlot({ value: 3 }) });
            const record = { value: createOrdinaryRecord(persistent, prototype.value as AllocatedRecord) };
            assert.deepStrictEqual(readProperty(record, 'inherited', site(), context), { value: 3 });
            assert.deepStrictEqual(readProperty(record, 'missing', site(), context), { value: undefined });
        });

        test('adds a property below a persistent prototype through the journal', function () {
            const context = trustingContext();
            const prototype = createOrdinaryRecord(persistent, null);
            const record = createOrdinaryRecord(context.allocation, prototype);
            const reference = propertyReference({ value: record }, 'added', site(), context);
            assert.deepStrictEqual(reference?.assign?.({ value: 2 }), { value: 2 });
            assert.deepStrictEqual(record.ownSlot('added'), dataSlot({ value: 2 }));
        });
    });

    suite('own entries', function () {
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

        test('trusts every slot of a fixed object and refuses writes to it', function () {
            const slot = dataSlot({ value: 1 });
            const context = trustingContext();
            const fixed = { value: createFixedRecord(constant(slot), constant([])) };
            assert.deepStrictEqual(readProperty(fixed, 'any', site(), context), { value: 1 });
            assert.strictEqual(propertyReference(fixed, 'any', site(), context)?.assign?.({ value: 2 }), undefined);
        });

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

        test('lists entries of a fixed object but not of an object from an earlier evaluation', function () {
            const slot = dataSlot({ value: 1 });
            const context = trustingContext();
            const fixed = createFixedRecord(constant(slot), constant([ [ 'fixed', slot ] ]));
            const earlier = createOrdinaryRecord({}, null);
            assert.deepStrictEqual(ownEntriesOf(fixed, context), [ [ 'fixed', slot ] ]);
            assert.strictEqual(ownEntriesOf(earlier, context), undefined);
        });
    });
});
