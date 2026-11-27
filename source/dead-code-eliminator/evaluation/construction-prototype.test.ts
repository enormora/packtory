import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { constructionValue } from './construction-value.ts';
import { readOnlyBinding } from './evaluation-context.ts';
import { createOrdinaryRecord } from './object-model.ts';
import { applyFunction, createCallEvaluator } from './callee-evaluation.ts';
import { evaluated } from './primitive-value.ts';

suite('construction prototype', function () {
    test('fails to construct when the prototype of the constructor cannot be read', function () {
        const source = createProject().createSourceFile('input.js', 'const make = function () {};\nnew make();');
        const context = { ...createBoundedEvaluationContext(0, 100), apply: applyFunction };
        const declaration = source.getVariableDeclarationOrThrow('make');
        const closure = declaration.getInitializerIfKindOrThrow(SyntaxKind.FunctionExpression);
        const value = {
            value: {
                closure,
                scope: context.locals,
                lexicalThis: undefined,
                object: createOrdinaryRecord({}, 'unknown'),
                bound: undefined
            }
        };
        context.locals.set(declaration, readOnlyBinding(value, context.allocation));
        const construction = source.getFirstDescendantByKindOrThrow(SyntaxKind.NewExpression);
        assert.strictEqual(constructionValue(construction, context), undefined);
    });

    for (const [ depth, expected ] of [ [ 20, evaluated('object') ], [ 40, undefined ] ] as const) {
        test(`bounds nested construction at depth ${String(depth)}`, function () {
            const nested = `${'new Empty('.repeat(depth)}0${')'.repeat(depth)}`;
            const source = createProject().createSourceFile(
                'input.js',
                `(() => { class Empty {} return typeof ${nested}; })();`
            );
            const context = createBoundedEvaluationContext(0, 100_000);
            const call = source.getFirstDescendantByKindOrThrow(SyntaxKind.ExpressionStatement).getExpression();
            assert.deepStrictEqual(
                context.evaluate(call, { ...context, call: createCallEvaluator(source)() }),
                expected
            );
        });
    }
});
