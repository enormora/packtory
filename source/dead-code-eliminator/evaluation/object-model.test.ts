import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { SourceFile } from 'ts-morph';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import type { AbstractValue, Allocation, PropertySlot } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import {
    accessorSlot,
    createOrdinaryRecord,
    dataSlot,
    propertyReference,
    readProperty,
    wasInstalledAsPrototype
} from './object-model.ts';

const getterResult = { value: 'from getter' };

function accessorContext(): EvaluationContext {
    return {
        ...createBoundedEvaluationContext(0, 100),
        apply(invocation) {
            return invocation.values.length === 0 ? getterResult : invocation.values[0];
        }
    };
}

function site(): SourceFile {
    const source = createProject().createSourceFile('input.js', 'export {};');
    establishEvaluationEnvironment([ source ], resolveRuntimeModule);
    return source;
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

    suite('objects from an earlier evaluation', function () {
        test('reads fixed data, unknown writable data and fixed getters', function () {
            const context = accessorContext();
            const record = recordWith({}, earlierEvaluationSlots());
            assert.deepStrictEqual(readProperty(record, 'fixed', site(), context), { value: 1 });
            assert.deepStrictEqual(readProperty(record, 'writable', site(), context), {
                value: { opaque: 'value', origin: undefined }
            });
            assert.strictEqual(readProperty(record, 'configurable', site(), context), undefined);
            assert.deepStrictEqual(readProperty(record, 'getter', site(), context), getterResult);
            assert.strictEqual(readProperty(record, 'missing', site(), context), undefined);
            assert.strictEqual(readProperty(record, 'plain', site(), context), undefined);
            assert.strictEqual(readProperty(record, 'plainGetter', site(), context), undefined);
        });

        test('refuses writes', function () {
            const reference = propertyReference(
                recordWith({}, earlierEvaluationSlots()),
                'writable',
                site(),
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
            assert.deepStrictEqual(readProperty(record, 'setter', site(), context), { value: undefined });
            assert.deepStrictEqual(readProperty(record, 'getter', site(), context), getterResult);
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
                const reference = propertyReference(accessorRecord(context), key, site(), context);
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
            const reference = propertyReference({ value: record }, 'added', site(), context);
            assert.deepStrictEqual(reference?.assign?.({ value: 2 }), { value: 2 });
            assert.deepStrictEqual(record.ownSlot('added'), dataSlot({ value: 2 }));
        });

        test('adds a property below a fixed prototype from an earlier evaluation', function () {
            const context = accessorContext();
            const fixed = { ...createOrdinaryRecord({}, null), mutable: false };
            const record = createOrdinaryRecord(context.allocation, fixed);
            const reference = propertyReference({ value: record }, 'added', site(), context);
            assert.deepStrictEqual(reference?.value, { value: undefined });
            assert.deepStrictEqual(reference.assign?.({ value: 2 }), { value: 2 });
        });

        test('refuses to shadow a property of a prototype from an earlier evaluation', function () {
            const context = accessorContext();
            const prototype = createOrdinaryRecord({}, null);
            prototype.defineSlot('shared', { ...dataSlot({ value: 1 }), configurable: false });
            const record = createOrdinaryRecord(context.allocation, prototype);
            const reference = propertyReference({ value: record }, 'shared', site(), context);
            assert.deepStrictEqual(reference?.value, { value: { opaque: 'value', origin: undefined } });
            assert.strictEqual(reference.assign?.({ value: 2 }), undefined);
        });

        test('refuses new properties below a prototype from an earlier evaluation', function () {
            const context = accessorContext();
            const record = createOrdinaryRecord(context.allocation, createOrdinaryRecord({}, null));
            assert.strictEqual(propertyReference({ value: record }, 'added', site(), context), undefined);
        });
    });
});
