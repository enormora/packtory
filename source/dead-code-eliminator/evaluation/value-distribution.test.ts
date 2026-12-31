import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { evaluateAbstractBinary, evaluateAbstractUnary } from './abstract-operation.ts';
import { opaqueResult } from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import { distributedResult, eitherResult } from './value-distribution.ts';

suite('value distribution', function () {
    test('joins distinct alternatives and collapses duplicates', function () {
        const shared = opaqueResult('value');
        assert.deepStrictEqual(eitherResult(evaluated(1), evaluated(1)), evaluated(1));
        assert.strictEqual(eitherResult(shared, shared), shared);
        const repeated = eitherResult(evaluated(2), evaluated(1));
        assert.deepStrictEqual(
            eitherResult(evaluated(1), repeated),
            { value: { alternatives: [ evaluated(1), evaluated(2) ] } }
        );
        assert.deepStrictEqual(eitherResult(evaluated(0), evaluated(-0)), {
            value: { alternatives: [ evaluated(0), evaluated(-0) ] }
        });
    });

    test('collapses more than four alternatives into an opaque value', function () {
        const numbers = [ 3, 4, 5 ].map(evaluated).reduce(eitherResult, evaluated(2));
        assert.deepStrictEqual(numbers, {
            value: { alternatives: [ evaluated(2), evaluated(3), evaluated(4), evaluated(5) ] }
        });
        assert.deepStrictEqual(eitherResult(numbers, evaluated(1)), opaqueResult('primitive'));
        assert.deepStrictEqual(eitherResult(numbers, evaluated(1n)), opaqueResult('value'));
    });

    test('distributes operators over alternatives and fails when any combination fails', function () {
        const numbers = eitherResult(evaluated(1), evaluated(2));
        assert.deepStrictEqual(
            evaluateAbstractBinary(SyntaxKind.PlusToken, numbers, evaluated(10)),
            eitherResult(evaluated(11), evaluated(12))
        );
        assert.deepStrictEqual(
            evaluateAbstractUnary(SyntaxKind.MinusToken, numbers),
            eitherResult(evaluated(-1), evaluated(-2))
        );
        const numberOrBigInt = eitherResult(evaluated(1), evaluated(1n));
        assert.strictEqual(
            evaluateAbstractBinary(SyntaxKind.PlusToken, numberOrBigInt, evaluated(1)),
            undefined
        );
        for (const accepted of [ 1, 2 ]) {
            assert.strictEqual(
                distributedResult(numbers, function (alternative) {
                    return alternative.value === accepted ? alternative : undefined;
                }),
                undefined
            );
        }
    });
});
