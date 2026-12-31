import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createEvaluableSource } from '../../test-libraries/evaluable-source.ts';
import { accessorSlot, dataSlot, type AbstractValue, type Allocation, type PropertySlot } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import {
    propertyReference,
    readProperty
} from './object-model.ts';
import { createOrdinaryRecord } from './allocated-record.ts';

const getterResult = { value: 'from getter' };

function accessorContext(): EvaluationContext {
    return {
        ...createBoundedEvaluationContext(0, 100),
        apply(invocation) {
            return invocation.values.length === 0 ? getterResult : invocation.values[0];
        }
    };
}

function recordWith(
    allocation: Allocation,
    slots: Readonly<Record<string, PropertySlot>>
): AbstractValue {
    const record = createOrdinaryRecord(allocation, null);
    for (const [ key, slot ] of Object.entries(slots)) {
        record.defineSlot(key, slot);
    }
    return { value: record };
}

function accessorRecord(context: EvaluationContext): AbstractValue {
    const base = createOrdinaryRecord(context.allocation, null);
    base.defineSlot('inherited', accessorSlot(undefined, { value: 'set' }));
    base.defineSlot('inheritedReadOnly', accessorSlot({ value: 'get' }, undefined));
    base.defineSlot('inheritedFixed', { ...dataSlot({ value: 1 }), writable: false });
    const record = createOrdinaryRecord(context.allocation, base);
    record.defineSlot('own', accessorSlot(undefined, { value: 'set' }));
    record.defineSlot('ownReadOnly', accessorSlot({ value: 'get' }, undefined));
    return { value: record };
}

function earlierEvaluationSlots(): Readonly<Record<string, PropertySlot>> {
    const fixed: PropertySlot = { ...dataSlot({ value: 1 }), writable: false, configurable: false };
    return {
        fixed,
        writable: { ...fixed, writable: true },
        plain: dataSlot({ value: 1 }),
        plainGetter: accessorSlot({ value: 'getter' }, undefined),
        configurable: { ...fixed, configurable: true },
        getter: { ...accessorSlot({ value: 'getter' }, undefined), configurable: false }
    };
}

suite('object model', function () {
    suite('objects from an earlier evaluation', function () {
        test('reads fixed data, unknown writable data and fixed getters', function () {
            const context = accessorContext();
            const record = recordWith({}, earlierEvaluationSlots());
            assert.deepStrictEqual(readProperty(record, 'fixed', createEvaluableSource('export {};'), context), {
                value: 1
            });
            assert.deepStrictEqual(readProperty(record, 'writable', createEvaluableSource('export {};'), context), {
                value: { opaque: 'value', origin: undefined }
            });
            assert.strictEqual(
                readProperty(record, 'configurable', createEvaluableSource('export {};'), context),
                undefined
            );
            assert.deepStrictEqual(
                readProperty(record, 'getter', createEvaluableSource('export {};'), context),
                getterResult
            );
            assert.strictEqual(
                readProperty(record, 'missing', createEvaluableSource('export {};'), context),
                undefined
            );
            assert.strictEqual(readProperty(record, 'plain', createEvaluableSource('export {};'), context), undefined);
            assert.strictEqual(
                readProperty(record, 'plainGetter', createEvaluableSource('export {};'), context),
                undefined
            );
        });

        test('refuses writes', function () {
            const reference = propertyReference(
                recordWith({}, earlierEvaluationSlots()),
                'writable',
                createEvaluableSource('export {};'),
                accessorContext()
            );
            assert.strictEqual(reference?.assign?.({ value: 2 }), undefined);
        });
    });

    suite('objects from the current evaluation', function () {
        test('reads setter-only accessors as undefined and calls getters', function () {
            const context = accessorContext();
            const record = recordWith(context.allocation, {
                setter: accessorSlot(undefined, { value: 'set' }),
                getter: accessorSlot({ value: 'get' }, undefined)
            });
            assert.deepStrictEqual(readProperty(record, 'setter', createEvaluableSource('export {};'), context), {
                value: undefined
            });
            assert.deepStrictEqual(
                readProperty(record, 'getter', createEvaluableSource('export {};'), context),
                getterResult
            );
        });

        for (
            const [ key, expected ] of [
                [ 'own', { value: 2 } ],
                [ 'inherited', { value: 2 } ],
                [ 'ownReadOnly', undefined ],
                [ 'inheritedReadOnly', undefined ],
                [ 'inheritedFixed', undefined ]
            ] as const
        ) {
            test(`writes ${key} only through a setter or writable data`, function () {
                const context = accessorContext();
                const reference = propertyReference(
                    accessorRecord(context),
                    key,
                    createEvaluableSource('export {};'),
                    context
                );
                assert.deepStrictEqual(reference?.assign?.({ value: 2 }), expected);
            });
        }

        test('defines a property missing from a two-level prototype chain', function () {
            const context = accessorContext();
            const grandparent = createOrdinaryRecord(context.allocation, null);
            const record = createOrdinaryRecord(
                context.allocation,
                createOrdinaryRecord(context.allocation, grandparent)
            );
            const reference = propertyReference(
                { value: record },
                'added',
                createEvaluableSource('export {};'),
                context
            );
            assert.deepStrictEqual(reference?.assign?.({ value: 2 }), { value: 2 });
            assert.deepStrictEqual(record.ownSlot('added'), dataSlot({ value: 2 }));
        });

        test('adds a property below a fixed prototype from an earlier evaluation', function () {
            const context = accessorContext();
            const fixed = { ...createOrdinaryRecord({}, null), mutable: false };
            const record = createOrdinaryRecord(context.allocation, fixed);
            const reference = propertyReference(
                { value: record },
                'added',
                createEvaluableSource('export {};'),
                context
            );
            assert.deepStrictEqual(reference?.value, { value: undefined });
            assert.deepStrictEqual(reference.assign?.({ value: 2 }), { value: 2 });
        });

        test('refuses to shadow a property of a prototype from an earlier evaluation', function () {
            const context = accessorContext();
            const prototype = createOrdinaryRecord({}, null);
            prototype.defineSlot('shared', { ...dataSlot({ value: 1 }), configurable: false });
            const record = createOrdinaryRecord(context.allocation, prototype);
            const reference = propertyReference(
                { value: record },
                'shared',
                createEvaluableSource('export {};'),
                context
            );
            assert.deepStrictEqual(reference?.value, { value: { opaque: 'value', origin: undefined } });
            assert.strictEqual(reference.assign?.({ value: 2 }), undefined);
        });

        test('refuses new properties below a prototype from an earlier evaluation', function () {
            const context = accessorContext();
            const record = createOrdinaryRecord(context.allocation, createOrdinaryRecord({}, null));
            assert.strictEqual(
                propertyReference({ value: record }, 'added', createEvaluableSource('export {};'), context),
                undefined
            );
        });
    });
});
