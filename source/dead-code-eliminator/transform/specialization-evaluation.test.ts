import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind, type Expression } from 'ts-morph';
import { createPackageBundle, topLevelValue } from '../../test-libraries/package-evaluation-fixtures.ts';
import type { PrimitiveEvaluator } from '../evaluation/constant-evaluation.ts';
import { evaluated, type EvaluatedValue } from '../evaluation/primitive-value.ts';
import { createSpecializationEvaluator } from './specialization-evaluation.ts';

type EvaluatorUse = readonly [result: EvaluatedValue | undefined, evaluated: readonly string[]];
type Selection = (value: Expression) => Expression;

function wholeValue(value: Expression): Expression {
    return value;
}

function chainReceiver(value: Expression): Expression {
    return value.asKindOrThrow(SyntaxKind.PropertyAccessExpression).getExpression();
}

function specializedValue(initializer: string, select: Selection): EvaluatorUse {
    const source = createPackageBundle({
        analyzed: 'all',
        bundle: { 'index.js': `import * as lib from "color-lib";\nconst value = ${initializer};\nexport {};` },
        dependency: {
            'index.js': 'export function make() { return new Set(); }\nexport function count() { return 1; }'
        },
        entry: 'index.js'
    });
    const evaluatedBy: string[] = [];
    function recording(name: string): PrimitiveEvaluator {
        return function (expression) {
            evaluatedBy.push(`${name} ${expression.getText()}`);
            return evaluated(name);
        };
    }
    const evaluate = createSpecializationEvaluator({
        standalone: recording('standalone'),
        withinPackageChain: recording('chain')
    });
    return [ evaluate(select(topLevelValue(source))), evaluatedBy ];
}

suite('specialization evaluation', function () {
    test('does not evaluate package calls that never return a primitive', function () {
        assert.deepStrictEqual(specializedValue('lib.make()', wholeValue), [ undefined, [] ]);
    });

    test('evaluates other package calls on their own', function () {
        assert.deepStrictEqual(specializedValue('lib.count()', wholeValue), [
            evaluated('standalone'),
            [ 'standalone lib.count()' ]
        ]);
    });

    test('evaluates receivers of package chains without interpreting packages', function () {
        assert.deepStrictEqual(specializedValue('lib.count().size', chainReceiver), [
            evaluated('chain'),
            [ 'chain lib.count()' ]
        ]);
    });
});
