import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import {
    isClosureResult,
    isPrimitiveResult,
    isRecordResult,
    opaqueResult,
    type AbstractValue
} from './abstract-value.ts';
import { evaluateAbstractBinary } from './abstract-operation.ts';
import { createOrdinaryRecord } from './allocated-record.ts';
import { evaluated } from './primitive-value.ts';
import { typeOfResult } from './value-outcome.ts';

function exponentiation(base: bigint, exponent: bigint): AbstractValue | undefined {
    return evaluateAbstractBinary(SyntaxKind.AsteriskAsteriskToken, evaluated(base), evaluated(exponent));
}

const objectOperand = 'object operand';

function operandValue(operand: AbstractValue | typeof objectOperand): AbstractValue {
    return operand === objectOperand ? { value: createOrdinaryRecord({}, 'object') } : operand;
}

suite('abstract values', function () {
    suite('abstract binary values', function () {
        for (const operator of [ SyntaxKind.PlusToken, SyntaxKind.EqualsEqualsToken ]) {
            test(`does not coerce records for ${SyntaxKind[operator]}`, function () {
                const record = {
                    value: {
                        allocation: {},
                        prototype: 'object',
                        mutable: true,
                        ownSlot() {
                            throw new Error('unexpected record coercion');
                        },
                        ownEntries() {
                            throw new Error('unexpected record coercion');
                        },
                        defineSlot() {
                            throw new Error('unexpected record coercion');
                        },
                        collection: undefined,
                        entry() {
                            throw new Error('unexpected record coercion');
                        },
                        defineEntry() {
                            throw new Error('unexpected record coercion');
                        },
                        collectionEntries() {
                            throw new Error('unexpected record coercion');
                        },
                        copy() {
                            throw new Error('unexpected record coercion');
                        }
                    } as const
                };
                const primitive = evaluated(1);
                assert.strictEqual(evaluateAbstractBinary(operator, record, primitive), undefined);
                assert.strictEqual(evaluateAbstractBinary(operator, primitive, record), undefined);
            });
        }
    });

    suite('symbol operands', function () {
        const symbol = { value: Symbol('key') };
        for (
            const [ name, left, right ] of [
                [ 'appending', evaluated('x'), symbol ],
                [ 'prepending', symbol, evaluated('x') ]
            ] as const
        ) {
            test(`rejects ${name} a symbol`, function () {
                assert.strictEqual(evaluateAbstractBinary(SyntaxKind.PlusToken, left, right), undefined);
            });
        }
    });

    suite('loose equality with nullish values', function () {
        for (
            const [ name, operator, left, right, expected ] of [
                [ 'object == null', SyntaxKind.EqualsEqualsToken, objectOperand, evaluated(null), evaluated(false) ],
                [
                    'undefined == object',
                    SyntaxKind.EqualsEqualsToken,
                    evaluated(undefined),
                    objectOperand,
                    evaluated(false)
                ],
                [
                    'object != undefined',
                    SyntaxKind.ExclamationEqualsToken,
                    objectOperand,
                    evaluated(undefined),
                    evaluated(true)
                ],
                [
                    'null != object',
                    SyntaxKind.ExclamationEqualsToken,
                    evaluated(null),
                    objectOperand,
                    evaluated(true)
                ],
                [
                    'null == undefined',
                    SyntaxKind.EqualsEqualsToken,
                    evaluated(null),
                    evaluated(undefined),
                    evaluated(true)
                ],
                [ 'object == 0', SyntaxKind.EqualsEqualsToken, objectOperand, evaluated(0), undefined ],
                [ 'object + null', SyntaxKind.PlusToken, objectOperand, evaluated(null), undefined ],
                [
                    'opaque object == null',
                    SyntaxKind.EqualsEqualsToken,
                    opaqueResult('object'),
                    evaluated(null),
                    undefined
                ]
            ] as const
        ) {
            test(`evaluates ${name}`, function () {
                assert.deepStrictEqual(
                    evaluateAbstractBinary(operator, operandValue(left), operandValue(right)),
                    expected
                );
            });
        }
    });

    suite('opaque array values', function () {
        test('reports an array of unknown contents as an object that is neither primitive nor record', function () {
            const array = opaqueResult('array');

            assert.strictEqual(typeOfResult(array), 'object');
            assert.strictEqual(isPrimitiveResult(array), false);
            assert.strictEqual(isRecordResult(array), false);
            assert.deepStrictEqual(
                evaluateAbstractBinary(SyntaxKind.EqualsEqualsEqualsToken, array, array),
                opaqueResult('primitive')
            );
        });
    });

    suite('oversized bigint values', function () {
        test('keeps an exponentiation beyond the evaluation bound as a bigint of unknown value', function () {
            const oversized = exponentiation(2n, 4096n);
            assertDefined(oversized);

            assert.strictEqual(typeOfResult(oversized), 'bigint');
            assert.strictEqual(isPrimitiveResult(oversized), false);
            assert.strictEqual(isRecordResult(oversized), false);
        });

        test('keeps a negative base beyond the evaluation bound as an oversized bigint', function () {
            const oversized = exponentiation(-2n, 4097n);
            assertDefined(oversized);

            assert.strictEqual(typeOfResult(oversized), 'bigint');
        });

        test('computes small exponentiations exactly', function () {
            assert.deepStrictEqual(exponentiation(2n, 10n), evaluated(1024n));
            assert.deepStrictEqual(exponentiation(0n, 5000n), evaluated(0n));
        });

        for (const [ base, exponent ] of [ [ 2n, -1n ], [ 0n, -1n ], [ 2n, 2_000_000n ] ] as const) {
            test(`rejects ${base}n ** ${exponent}n because it may throw`, function () {
                assert.strictEqual(exponentiation(base, exponent), undefined);
            });
        }

        for (const operator of [ SyntaxKind.EqualsEqualsEqualsToken, SyntaxKind.ExclamationEqualsEqualsToken ]) {
            test(`keeps ${SyntaxKind[operator]} of oversized bigints as an unknown boolean`, function () {
                const oversized = exponentiation(2n, 4096n);
                assertDefined(oversized);

                assert.deepStrictEqual(
                    evaluateAbstractBinary(operator, oversized, oversized),
                    opaqueResult('primitive')
                );
                assert.deepStrictEqual(
                    evaluateAbstractBinary(operator, evaluated(1n), oversized),
                    opaqueResult('primitive')
                );
            });
        }

        test('does not combine an oversized bigint with further arithmetic', function () {
            const oversized = exponentiation(2n, 4096n);
            assertDefined(oversized);

            assert.strictEqual(evaluateAbstractBinary(SyntaxKind.PlusToken, oversized, evaluated(1n)), undefined);
        });
    });

    suite('closure values', function () {
        test('recognizes only closure values as closures', function () {
            for (const value of [ evaluated(null), evaluated('closure'), opaqueResult('callable') ]) {
                assert.strictEqual(isClosureResult(value), false);
            }
        });
    });
});
