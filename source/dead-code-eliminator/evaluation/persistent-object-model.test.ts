import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import type { SourceFile } from 'ts-morph';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import type { AbstractValue, AllocatedRecord, Allocation, PropertySlot } from './abstract-value.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import {
    createFixedRecord,
    createOrdinaryRecord,
    dataSlot,
    ownEntriesOf,
    propertyReference,
    readProperty
} from './object-model.ts';

function site(): SourceFile {
    const source = createProject().createSourceFile('input.js', 'export {};');
    establishEvaluationEnvironment([ source ], [], resolveRuntimeModule);
    return source;
}

function recordWith(allocation: Allocation, slots: Readonly<Record<string, PropertySlot>>): AbstractValue {
    const record = createOrdinaryRecord(allocation, null);
    for (const [ key, slot ] of Object.entries(slots)) {
        record.defineSlot(key, slot);
    }
    return { value: record };
}

suite('object model state', function () {
    suite('objects of persistent module state', function () {
        const persistent = { persistent: true };

        test('reads every slot and records writes without changing the object', function () {
            const context = createBoundedEvaluationContext(0, 100);
            const record = recordWith(persistent, { plain: dataSlot({ value: 1 }) });
            assert.deepStrictEqual(readProperty(record, 'plain', site(), context), { value: 1 });
            const reference = propertyReference(record, 'plain', site(), context);
            assert.deepStrictEqual(reference?.assign({ value: 2 }), { value: 2 });
            assert.deepStrictEqual(readProperty(record, 'plain', site(), context), { value: 2 });
            assert.deepStrictEqual(readProperty(record, 'plain', site(), createBoundedEvaluationContext(0, 100)), {
                value: 1
            });
            assert.strictEqual(context.journal.isRestored(), false);
        });

        test('inherits a missing slot from the prototype chain', function () {
            const context = createBoundedEvaluationContext(0, 100);
            const prototype = recordWith(persistent, { inherited: dataSlot({ value: 3 }) });
            const record = { value: createOrdinaryRecord(persistent, prototype.value as AllocatedRecord) };
            assert.deepStrictEqual(readProperty(record, 'inherited', site(), context), { value: 3 });
            assert.deepStrictEqual(readProperty(record, 'missing', site(), context), { value: undefined });
        });

        test('adds a property below a persistent prototype through the journal', function () {
            const context = createBoundedEvaluationContext(0, 100);
            const prototype = createOrdinaryRecord(persistent, null);
            const record = createOrdinaryRecord(context.allocation, prototype);
            const reference = propertyReference({ value: record }, 'added', site(), context);
            assert.deepStrictEqual(reference?.assign({ value: 2 }), { value: 2 });
            assert.deepStrictEqual(record.ownSlot('added'), dataSlot({ value: 2 }));
        });
    });

    suite('own entries', function () {
        const slot = dataSlot({ value: 1 });

        test('lists entries of fresh and persistent objects', function () {
            const context = createBoundedEvaluationContext(0, 100);
            const fresh = createOrdinaryRecord(context.allocation, null);
            fresh.defineSlot('fresh', slot);
            const persistent = createOrdinaryRecord({ persistent: true }, null);
            context.journal.defineSlot(persistent, 'persistent', slot);
            assert.deepStrictEqual(ownEntriesOf(fresh, context), [ [ 'fresh', slot ] ]);
            assert.deepStrictEqual(ownEntriesOf(persistent, context), [ [ 'persistent', slot ] ]);
        });

        test('trusts every slot of a fixed object and refuses writes to it', function () {
            const context = createBoundedEvaluationContext(0, 100);
            const fixed = { value: createFixedRecord(constant(slot), constant([])) };
            assert.deepStrictEqual(readProperty(fixed, 'any', site(), context), { value: 1 });
            assert.strictEqual(propertyReference(fixed, 'any', site(), context)?.assign({ value: 2 }), undefined);
        });

        test('copies a fixed object as itself', function () {
            const fixed = createFixedRecord(constant(slot), constant([]));
            assert.strictEqual(fixed.copy(), fixed);
        });

        test('lists entries of a fixed object but not of an object from an earlier evaluation', function () {
            const context = createBoundedEvaluationContext(0, 100);
            const fixed = createFixedRecord(constant(slot), constant([ [ 'fixed', slot ] ]));
            const earlier = createOrdinaryRecord({ persistent: false }, null);
            assert.deepStrictEqual(ownEntriesOf(fixed, context), [ [ 'fixed', slot ] ]);
            assert.strictEqual(ownEntriesOf(earlier, context), undefined);
        });
    });
});
