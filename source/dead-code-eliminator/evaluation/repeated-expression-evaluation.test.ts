import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluateExpression } from './expression-evaluation.ts';

type RepeatedEvaluation = { readonly values: readonly unknown[]; readonly constantReads: readonly number[]; };
type ContextVariant = (context: EvaluationContext) => EvaluationContext;
type CountingContext = { readonly context: EvaluationContext; readonly constantReads: () => number; };

function createCountingContext(): CountingContext {
    let constantReads = 0;
    return {
        context: {
            ...createBoundedEvaluationContext(0, 100),
            readConstant(identifier) {
                constantReads += 1;
                return identifier.getText() === 'known' ? { value: 1 } : undefined;
            }
        },
        constantReads() {
            return constantReads;
        }
    };
}

function evaluateTwice(content: string, variant: ContextVariant): RepeatedEvaluation {
    const source = createProject().createSourceFile('input.ts', `const value=${content};`);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    const counting = createCountingContext();
    const first = evaluateExpression(expression, counting.context);
    const readsAfterFirst = counting.constantReads();
    const second = evaluateExpression(expression, variant(counting.context));
    return { values: [ first, second ], constantReads: [ readsAfterFirst, counting.constantReads() ] };
}

function sameContext(context: EvaluationContext): EvaluationContext {
    return context;
}

function copiedContext(context: EvaluationContext): EvaluationContext {
    return { ...context };
}

suite('repeated expression evaluation', function () {
    const cases = [
        {
            name: 'does not evaluate an unknown expression again within the same context',
            content: 'known + missing',
            variant: sameContext,
            expected: { values: [ undefined, undefined ], constantReads: [ 2, 2 ] }
        },
        {
            name: 'evaluates an unknown expression again within another context',
            content: 'known + missing',
            variant: copiedContext,
            expected: { values: [ undefined, undefined ], constantReads: [ 2, 4 ] }
        },
        {
            name: 'evaluates a known expression on every request',
            content: 'known + 1',
            variant: sameContext,
            expected: { values: [ { value: 2 }, { value: 2 } ], constantReads: [ 1, 2 ] }
        }
    ] as const;

    for (const { name, content, variant, expected } of cases) {
        test(name, function () {
            assert.deepStrictEqual(evaluateTwice(content, variant), expected);
        });
    }

    test('remembers an unknown operand after the enclosing expression fails', function () {
        const source = createProject().createSourceFile('input.ts', 'const value=known + missing;');
        const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
        const missing = expression.asKindOrThrow(SyntaxKind.BinaryExpression).getRight();
        const { context, constantReads } = createCountingContext();
        assert.strictEqual(evaluateExpression(expression, context), undefined);
        assert.strictEqual(evaluateExpression(missing, context), undefined);
        assert.strictEqual(constantReads(), 2);
    });
});
