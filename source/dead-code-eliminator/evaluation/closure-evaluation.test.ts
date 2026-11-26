import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function evaluatedValue(content: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

suite('closure evaluation', function () {
    for (
        const [ content, expected ] of [
            [ 'const make = (open) => (input) => open + input;\nconst value = make("[")("x");', '[x' ],
            [
                'const make = (open) => (input) => open + input;\nconst first = make("[");\n' +
                'const second = make("{");\nconst value = first("x") + second("x");',
                '[x{x'
            ],
            [
                'function read() { let count = 1; const get = () => count; count = 2; return get(); }\n' +
                'const value = read();',
                2
            ],
            [ 'function apply(callback, input) { return callback(input); }\nconst value = apply((v) => v + 1, 1);', 2 ],
            [ 'const increment = function (input) { return input + 1; };\nconst value = increment(1);', 2 ]
        ] as const
    ) {
        test(`calls a closure value: ${content}`, function () {
            assert.deepStrictEqual(evaluatedValue(content), evaluated(expected));
        });
    }

    for (
        const content of [
            'const run = () => compute();\nconst value = run();',
            'const run = async () => 1;\nconst value = run();',
            'const run = function () { return this; };\nconst value = run();',
            'with (scope) {}\nconst run = () => 1;\nconst value = run();'
        ]
    ) {
        test(`keeps an unsupported closure call unknown: ${content}`, function () {
            assert.strictEqual(evaluatedValue(content), undefined);
        });
    }
});
