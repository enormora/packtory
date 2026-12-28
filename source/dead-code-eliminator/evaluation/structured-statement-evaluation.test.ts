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
