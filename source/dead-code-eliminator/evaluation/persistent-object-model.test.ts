import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import type { SourceFile } from 'ts-morph';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import {
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type Allocation,
    type PropertySlot
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import {
    propertyReference,
    readProperty
} from './object-model.ts';
import { createFixedRecord, createOrdinaryRecord } from './allocated-record.ts';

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

    suite('fixed objects', function () {
        test('trusts every slot of a fixed object and refuses writes to it', function () {
            const slot = dataSlot({ value: 1 });
            const context = trustingContext();
            const fixed = { value: createFixedRecord(constant(slot), constant([])) };
            assert.deepStrictEqual(readProperty(fixed, 'any', site(), context), { value: 1 });
            assert.strictEqual(propertyReference(fixed, 'any', site(), context)?.assign?.({ value: 2 }), undefined);
        });
    });
});
