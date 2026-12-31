import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import {
    distributedResult,
    eitherResult,
    isClosureResult,
    nullishOf,
    strictlyEqualResults,
    truthinessOf,
    isPrimitiveResult,
    isRecordResult,
    opaqueResult,
    shortCircuitSelection,
    typeOfResult,
    type AbstractValue
} from './abstract-value.ts';
import { evaluateAbstractBinary, evaluateAbstractUnary } from './abstract-operation.ts';
import { createOrdinaryRecord } from './object-model.ts';
import { evaluated } from './primitive-value.ts';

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

    suite('short-circuit selection', function () {
        for (
            const [ operator, leftDescription, value, expected ] of [
                [ SyntaxKind.QuestionQuestionToken, 'undefined', evaluated(undefined), 'right' ],
                [ SyntaxKind.QuestionQuestionToken, 'null', evaluated(null), 'right' ],
                [ SyntaxKind.QuestionQuestionToken, 'zero', evaluated(0), 'left' ],
                [ SyntaxKind.QuestionQuestionToken, 'an unknown value', opaqueResult('value'), 'either' ],
                [ SyntaxKind.QuestionQuestionToken, 'an opaque array', opaqueResult('array'), 'left' ],
                [ SyntaxKind.AmpersandAmpersandToken, 'an opaque primitive', opaqueResult('primitive'), 'either' ],
                [ SyntaxKind.BarBarToken, 'an opaque array', opaqueResult('array'), 'left' ],
                [ SyntaxKind.QuestionToken, 'zero', evaluated(0), undefined ]
            ] as const
        ) {
            test(`selects ${String(expected)} for ${SyntaxKind[operator]} with ${leftDescription}`, function () {
                assert.strictEqual(shortCircuitSelection(operator, value), expected);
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

    suite('value alternatives', function () {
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

        test('answers truthiness and nullish checks only when all alternatives agree', function () {
            const truthy = eitherResult(evaluated(1), evaluated('a'));
            const falsy = eitherResult(evaluated(0), evaluated(null));
            assert.strictEqual(truthinessOf(truthy), true);
            assert.strictEqual(truthinessOf(falsy), false);
            const disagreeing = eitherResult(evaluated(1), evaluated(0));
            assert.strictEqual(truthinessOf(disagreeing), undefined);
            assert.strictEqual(nullishOf(falsy), undefined);
            assert.strictEqual(nullishOf(truthy), false);
        });

        test('answers type and strict equality only when all alternatives agree', function () {
            const mixed = eitherResult(evaluated(1), evaluated('a'));
            assert.strictEqual(typeOfResult(mixed), undefined);
            const numbers = eitherResult(evaluated(1), evaluated(2));
            assert.strictEqual(typeOfResult(numbers), 'number');
            assert.strictEqual(strictlyEqualResults(mixed, evaluated(1)), undefined);
            assert.strictEqual(strictlyEqualResults(mixed, evaluated(2)), false);
            const numberOrBigInt = eitherResult(evaluated(1), evaluated(1n));
            assert.strictEqual(strictlyEqualResults(evaluated(1), numberOrBigInt), undefined);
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
});
