import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createBoundedEvaluationContext } from '../../test-libraries/bounded-evaluation-context.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';
import { evaluateSwitch } from './switch-evaluation.ts';

function runValue(body: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile(
        'input.js',
        `function run() { ${body} }\nconst value = run();\nexport {};`
    );
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

suite('switch evaluation', function () {
    suite('switch evaluation budgets', function () {
        for (const budget of [ 0, 1 ]) {
            test(`stops at the first exhausted step with budget ${budget}`, function () {
                const source = createProject().createSourceFile('input.ts', 'switch(1){case 1:;}');
                let consumed = 0;
                const context = {
                    ...createBoundedEvaluationContext(0, 100),
                    consume() {
                        consumed += 1;
                        assert.ok(consumed <= budget + 1);
                        return consumed <= budget;
                    },
                    evaluate() {
                        return { value: 1 };
                    },
                    execute() {
                        assert.fail('exhausted switches must not execute statements');
                    }
                };
                assert.strictEqual(
                    evaluateSwitch(source.getFirstDescendantByKindOrThrow(SyntaxKind.SwitchStatement), context),
                    undefined
                );
                assert.strictEqual(consumed, budget + 1);
            });
        }
    });

    suite('switch evaluation semantics', function () {
        for (
            const [ body, expected ] of [
                [ 'switch (2) { case 1: return 1; case 2: return 2; } return 3;', 2 ],
                [ 'switch (3) { case 1: return 1; default: return 5; case 2: return 2; }', 5 ],
                [ 'switch (3) { case 1: return 1; } return 4;', 4 ],
                [ 'let count = 0; switch (1) { case 1: count += 1; case 2: count += 10; } return count;', 11 ],
                [ 'let count = 0; switch (1) { case 1: count += 1; break; case 2: count += 10; } return count;', 1 ],
                [
                    'let count = 0; for (let i = 0; i < 2; i++) { switch (i) { case 0: continue; } count += 1; } return count;',
                    1
                ],
                [ 'let value = 1; switch (1) { case 1: let value = 2; } return value;', 1 ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }

        for (
            const body of [
                'switch (compute()) { case 1: return 1; } return 2;',
                'switch (1) { case compute(): return 1; case 1: return 2; } return 3;',
                'switch (1) { case 1: compute(); } return 2;'
            ]
        ) {
            test(`leaves ${body} unknown`, function () {
                assert.strictEqual(runValue(body), undefined);
            });
        }
    });
});
