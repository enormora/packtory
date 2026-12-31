import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import type { Allocation } from './abstract-value.ts';
import {
    bindingReference,
    createEvaluationBudget,
    declarationOf,
    writableBinding
} from './evaluation-context.ts';

suite('evaluation context', function () {
    test('reads and journals a persistent cell', function () {
        const source = createProject().createSourceFile('input.js', 'undeclared;');
        const identifier = source.getFirstDescendantByKindOrThrow(SyntaxKind.Identifier);
        const persistent = {};
        const context = {
            ...createBoundedEvaluationContext(0, 100),
            trustsPackageState(allocation: Allocation) {
                return allocation === persistent;
            }
        };
        const cell = writableBinding({ value: 1 }, persistent);
        context.locals.set(identifier, cell);
        const reference = bindingReference(identifier, context);
        assert.deepStrictEqual(reference?.assign?.({ value: 2 }), { value: 2 });
        assert.deepStrictEqual(bindingReference(identifier, context)?.value, { value: 2 });
        assert.deepStrictEqual(cell.value, { value: 1 });
    });

    test('hides a writable cell from an earlier evaluation that has no declared name', function () {
        const source = createProject().createSourceFile('input.js', 'undeclared;');
        const identifier = source.getFirstDescendantByKindOrThrow(SyntaxKind.Identifier);
        const context = createBoundedEvaluationContext(0, 100);
        context.locals.set(identifier, writableBinding({ value: 1 }, {}));
        const reference = bindingReference(identifier, context);
        assert.deepStrictEqual(reference, { value: { value: { opaque: 'value', origin: undefined } } });
    });

    suite('evaluation budget', function () {
        test('allows the configured number of steps and remains exhausted afterwards', function () {
            const consume = createEvaluationBudget(2);
            assert.deepStrictEqual([ consume(), consume(), consume(), consume() ], [ true, true, false, false ]);
        });

        test('rejects the first step when no steps are available', function () {
            assert.strictEqual(createEvaluationBudget(0)(), false);
        });

        for (const maximumSteps of [ -1, 0.5, Number.NaN ]) {
            test(`keeps an unavailable budget exhausted for ${maximumSteps}`, function () {
                const consume = createEvaluationBudget(maximumSteps);
                assert.deepStrictEqual([ consume(), consume() ], [ false, false ]);
            });
        }

        test('allows only complete steps from a fractional budget', function () {
            const consume = createEvaluationBudget(2.5);
            assert.deepStrictEqual([ consume(), consume(), consume(), consume() ], [ true, true, false, false ]);
        });

        test('supports large evaluation budgets', function () {
            const consume = createEvaluationBudget(Number.MAX_SAFE_INTEGER);
            assert.deepStrictEqual([ consume(), consume() ], [ true, true ]);
        });

        test('keeps separate evaluations independent', function () {
            const first = createEvaluationBudget(1);
            const second = createEvaluationBudget(1);
            assert.strictEqual(first(), true);
            assert.strictEqual(first(), false);
            assert.strictEqual(second(), true);
        });
    });

    test('rejects an identifier with merged declarations', function () {
        const source = createProject().createSourceFile('input.ts', 'var value=1;var value=2;const read=value;');
        const read = source.getVariableDeclarationOrThrow('read').getInitializerOrThrow();
        assert.strictEqual(declarationOf(read), undefined);
    });
});
