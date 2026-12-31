import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { opaqueResult } from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import { eitherResult } from './value-distribution.ts';
import { strictlyEqualResults } from './value-equality.ts';
import { nullishOf, shortCircuitSelection, truthinessOf, typeOfResult } from './value-outcome.ts';

suite('value outcomes', function () {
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
});
