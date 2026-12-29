import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function runValue(body: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile(
        'input.js',
        `function run() { ${body} }\nconst value = run();\nexport {};`
    );
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

suite('structured statements', function () {
    suite('try statements', function () {
        for (
            const [ body, expected ] of [
                [ 'let count = 1; try { count = 2; } finally { count += 1; } return count;', 3 ],
                [ 'try { return 1; } finally { }', 1 ],
                [ 'try { return 1; } finally { return 2; }', 2 ],
                [ 'try { return 3; } catch (error) { return 4; }', 3 ],
                [ 'try { } catch { } return 5;', 5 ],
                [ 'for (;;) { try { break; } finally { } } return 6;', 6 ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }

        for (
            const body of [
                'try { compute(); } finally { } return 1;',
                'try { } finally { compute(); } return 1;',
                'throw 1;'
            ]
        ) {
            test(`leaves ${body} unknown`, function () {
                assert.strictEqual(runValue(body), undefined);
            });
        }
    });

    suite('do statements', function () {
        for (
            const [ body, expected ] of [
                [ 'let count = 0; do { count += 1; } while (count < 3); return count;', 3 ],
                [ 'let count = 0; do { count += 1; } while (false); return count;', 1 ],
                [ 'do { return 7; } while (true);', 7 ],
                [ 'let count = 0; do { count += 1; break; } while (true); return count;', 1 ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }

        test('leaves an unknown first iteration unknown', function () {
            assert.strictEqual(runValue('do { compute(); } while (false); return 1;'), undefined);
        });
    });

    suite('hoisted declarations', function () {
        for (
            const [ body, expected ] of [
                [ 'var value; value = 3; return value;', 3 ],
                [ 'var value = 4; return value;', 4 ],
                [ 'var value; return typeof value;', 'undefined' ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }
    });

    suite('unknown operands', function () {
        for (
            const body of [
                'for (let i = 0; i < 2; compute()) {} return 1;',
                'return compute() ? 1 : 2;',
                'let value = 1; value += compute(); return value;'
            ]
        ) {
            test(`leaves ${body} unknown`, function () {
                assert.strictEqual(runValue(body), undefined);
            });
        }
    });

    suite('destructuring defaults', function () {
        for (
            const [ body, expected ] of [
                [ 'const { value = 5 } = { value: void 0 }; return value;', 5 ],
                [ 'const { value = 5 } = { value: 3 }; return value;', 3 ],
                [ 'const { value = 5 } = { value: null }; return value;', null ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }
    });
});
