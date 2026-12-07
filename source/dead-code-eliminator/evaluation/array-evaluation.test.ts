import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type ArrayLiteralExpression } from 'ts-morph';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { variableInitializer } from '../pure-expression-test-support.ts';
import { isRecordResult, type AllocatedRecord } from './abstract-value.ts';
import { maximumEvaluationDepth } from './evaluation-context.ts';
import { evaluateArray } from './array-evaluation.ts';
import { dataSlot } from './object-model.ts';

function arrayExpression(content: string): ArrayLiteralExpression {
    return variableInitializer(`const value=${content};`, 'value').asKindOrThrow(SyntaxKind.ArrayLiteralExpression);
}

function evaluatedArray(content: string): AllocatedRecord {
    const result = evaluateArray(arrayExpression(content), createBoundedEvaluationContext(0, 100));
    assertDefined(result);
    if (!isRecordResult(result)) {
        assert.fail('Expected a private array allocation');
    }
    return result.value;
}

suite('array evaluation bounds', function () {
    for (
        const [ content, depth, fuel ] of [
            [ '[]', maximumEvaluationDepth, 100 ],
            [ '[[]]', maximumEvaluationDepth - 1, 100 ],
            [ '[42]', 0, 0 ],
            [ '[,]', 0, 0 ],
            [ '[missing]', 0, 100 ],
            [ '[...[]]', 0, 100 ]
        ] as const
    ) {
        test(`rejects ${content} at depth ${depth} with ${fuel} steps`, function () {
            assert.strictEqual(
                evaluateArray(arrayExpression(content), createBoundedEvaluationContext(depth, fuel)),
                undefined
            );
        });
    }

    test('charges entries even when their value has an independent proof', function () {
        const context = {
            ...createBoundedEvaluationContext(0, 0),
            evaluate() {
                return { value: 42 };
            }
        };
        assert.strictEqual(evaluateArray(arrayExpression('[42]'), context), undefined);
    });

    test('keeps holes as missing own entries next to the length', function () {
        const array = evaluatedArray('[,42]');
        assert.deepStrictEqual(array.ownSlot('length'), {
            ...dataSlot({ value: 2 }),
            enumerable: false,
            configurable: false
        });
        assert.strictEqual(array.ownSlot('0'), undefined);
        assert.deepStrictEqual(array.ownSlot('1'), dataSlot({ value: 42 }));
        assert.deepStrictEqual(
            array.ownEntries()?.map(function ([ key ]) {
                return key;
            }),
            [ '1', 'length' ]
        );
    });

    test('replaces existing entries', function () {
        const array = evaluatedArray('[21]');
        assert.strictEqual(array.defineSlot('0', dataSlot({ value: 42 })), true);
        assert.deepStrictEqual(array.ownSlot('0'), dataSlot({ value: 42 }));
    });

    test('rejects length and named writes but grows with new entries', function () {
        const array = evaluatedArray('[21]');
        assert.strictEqual(array.defineSlot('length', dataSlot({ value: 2 })), false);
        assert.strictEqual(array.defineSlot('named', dataSlot({ value: 2 })), false);
        assert.strictEqual(array.defineSlot('2', dataSlot({ value: 3 })), true);
        assert.strictEqual(array.defineSlot('1', dataSlot({ value: 2 })), true);
        assert.deepStrictEqual(array.ownEntries(), [
            [ '0', dataSlot({ value: 21 }) ],
            [ '1', dataSlot({ value: 2 }) ],
            [ '2', dataSlot({ value: 3 }) ],
            [ 'length', { ...dataSlot({ value: 3 }), enumerable: false, configurable: false } ]
        ]);
        assert.deepStrictEqual(
            [ array.collection, array.defineEntry('key', { value: 1 }), array.entry('key') ],
            [ undefined, false, undefined ]
        );
    });
});
