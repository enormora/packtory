import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { writableBinding } from './evaluation-context.ts';
import { evaluateExpression } from './expression-evaluation.ts';

suite('bounded expression evaluation', function () {
    suite('array reads', function () {
        for (const [ content, value ] of [ [ '[21,42].length', 2 ], [ '[21,42][1]', 42 ] ] as const) {
            test(`evaluates the array read ${content}`, function () {
                const source = createProject().createSourceFile('input.ts', `const value=${content};`);
                assert.deepStrictEqual(
                    evaluateExpression(
                        source.getVariableDeclarationOrThrow('value').getInitializerOrThrow(),
                        createBoundedEvaluationContext(0, 100)
                    ),
                    { value }
                );
            });
        }
    });

    for (
        const { fuel, result, value } of [
            { fuel: 1, result: undefined, value: 1 },
            { fuel: 2, result: { value: 1 }, value: 2 }
        ]
    ) {
        test(`respects a reference evaluation budget of ${fuel}`, function () {
            const source = createProject().createSourceFile('input.ts', 'let value=1;value++;');
            const expression = source.getFirstDescendantByKindOrThrow(SyntaxKind.PostfixUnaryExpression);
            const context = createBoundedEvaluationContext(0, fuel);
            const reference = writableBinding({ value: 1 }, context.allocation);
            context.locals.set(source.getVariableDeclarationOrThrow('value'), reference);
            assert.deepStrictEqual(evaluateExpression(expression, context), result);
            assert.deepStrictEqual(reference.value, { value });
        });
    }

    test('preserves a binding when the assigned value cannot be evaluated', function () {
        const source = createProject().createSourceFile('input.ts', 'let value=1;value=missing;');
        const expression = source.getFirstDescendantByKindOrThrow(SyntaxKind.BinaryExpression);
        const context = createBoundedEvaluationContext(0, 100);
        const reference = writableBinding({ value: 1 }, context.allocation);
        context.locals.set(source.getVariableDeclarationOrThrow('value'), reference);
        assert.strictEqual(evaluateExpression(expression, context), undefined);
        assert.deepStrictEqual(reference.value, { value: 1 });
    });

    for (const operator of [ '<<=', '^=' ]) {
        test(`rejects unsupported ${operator} before evaluating its right operand`, function () {
            const source = createProject().createSourceFile('input.ts', `let value=1;value${operator}expensive();`);
            const expression = source.getFirstDescendantByKindOrThrow(SyntaxKind.BinaryExpression);
            const context = createBoundedEvaluationContext(0, 100);
            context.locals.set(
                source.getVariableDeclarationOrThrow('value'),
                writableBinding({ value: 1 }, context.allocation)
            );
            assert.strictEqual(
                evaluateExpression(expression, {
                    ...context,
                    evaluate() {
                        return assert.fail('Unsupported compound operators must not evaluate operands');
                    }
                }),
                undefined
            );
        });
    }

    for (const operator of [ 'in', 'instanceof' ]) {
        test(`evaluates ordinary ${operator} operands in source order`, function () {
            const source = createProject().createSourceFile('input.ts', `let value=1;value ${operator} other;`);
            const expression = source.getFirstDescendantByKindOrThrow(SyntaxKind.BinaryExpression);
            const context = createBoundedEvaluationContext(0, 100);
            context.locals.set(
                source.getVariableDeclarationOrThrow('value'),
                writableBinding({ value: 1 }, context.allocation)
            );
            const operands: string[] = [];
            assert.strictEqual(
                evaluateExpression(expression, {
                    ...context,
                    evaluate(operand) {
                        operands.push(operand.getText());
                        return { value: 1 };
                    }
                }),
                undefined
            );
            assert.deepStrictEqual(operands, [ 'value', 'other' ]);
        });
    }

    suite('expression evaluation budgets', function () {
        test('does not evaluate a literal after exhausting the step budget', function () {
            const source = createProject().createSourceFile('input.ts', 'const value=42;');
            assert.strictEqual(
                evaluateExpression(
                    source
                        .getVariableDeclarationOrThrow('value')
                        .getInitializerOrThrow(),
                    createBoundedEvaluationContext(0, 0)
                ),
                undefined
            );
        });
    });

    suite('reference evaluation budgets', function () {
        test('does not update a reference after exhausting its lookup budget', function () {
            const source = createProject().createSourceFile('input.ts', 'let value=1;++value;');
            const context = createBoundedEvaluationContext(0, 1);
            const reference = writableBinding({ value: 1 }, context.allocation);
            context.locals.set(source.getVariableDeclarationOrThrow('value'), reference);
            assert.strictEqual(
                evaluateExpression(source.getFirstDescendantByKindOrThrow(SyntaxKind.PrefixUnaryExpression), context),
                undefined
            );
            assert.deepStrictEqual(reference.value, { value: 1 });
        });
    });
});
