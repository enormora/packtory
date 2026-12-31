import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import type { AbstractValue } from './abstract-value.ts';
import { createOptimisticSourceEvaluation, createSourceEvaluation } from './constant-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';
import { eitherResult } from './value-distribution.ts';

function evaluatedValue(content: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

function knownValue(content: string): AbstractValue | undefined {
    const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).knownValue(expression);
}

suite('closure evaluation', function () {
    test('keeps a reassigned captured variable unknown in an optimistic evaluation outside an environment', function () {
        const content =
            'const read = (() => { let count = 0; function bump() { count += 1; } return () => count; })();\n' +
            'const value = read();\nexport {};';
        const source = createProject().createSourceFile('input.js', content);
        const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
        assert.strictEqual(createOptimisticSourceEvaluation(source).primitiveValue(expression), undefined);
    });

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
            [ 'const read = (() => { const fixed = 2; return () => fixed; })();\nconst value = read();', 2 ],
            [ 'const read = (() => { let fixed = 3; return () => fixed; })();\nconst value = read();', 3 ],
            [
                'const read = (() => { function inner() { return 4; } return () => inner(); })();\n' +
                'const value = read();',
                4
            ],
            [ 'const increment = function (input) { return input + 1; };\nconst value = increment(1);', 2 ],
            [ 'const read = function () { return this === undefined; };\nconst value = read();', true ],
            [ 'function read() { return this === undefined; }\nconst value = read();', true ],
            [
                'function run() { const holder = { value: 2, read() { return this.value; } }; return holder.read(); }\n' +
                'const value = run();',
                2
            ],
            [
                'function run() { const holder = { value: 3, read() { return (() => this.value)(); } }; return holder.read(); }\n' +
                'const value = run();',
                3
            ]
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
            'with (scope) {}\nconst run = () => 1;\nconst value = run();',
            'const read = () => late;\nconst value = read();\nconst late = 1;',
            'const counter = (() => { let count = 0; return () => ++count; })();\nconst value = counter();',
            'const reset = (() => { let count = 0; return () => { count = 1; return 1; }; })();\nconst value = reset();',
            'const read = (() => { let count = 0; function bump() { count += 1; } return () => count; })();\n' +
            'const value = read();'
        ]
    ) {
        test(`keeps an unsupported closure call unknown: ${content}`, function () {
            assert.strictEqual(evaluatedValue(content), undefined);
        });
    }

    suite('closures chosen by an unknown condition', function () {
        test('calls every closure a value may hold and joins the results', function () {
            assert.deepStrictEqual(
                knownValue('const pick = /x/ ? (v) => v : (v) => v + 1;\nconst value = pick(1);'),
                eitherResult(evaluated(1), evaluated(2))
            );
        });

        test('evaluates a factory that returns early on an unknown condition', function () {
            const content = [
                'const enabled = /x/;',
                'function format(open) { if (!enabled) { return (input) => input; } return (input) => open + input; }',
                'const bold = format("[");',
                'const value = bold("x");'
            ]
                .join('\n');

            assert.deepStrictEqual(knownValue(content), eitherResult(evaluated('[x'), evaluated('x')));
        });

        test('calls a function once per combination of alternative arguments', function () {
            assert.deepStrictEqual(
                knownValue(
                    'const pick = /x/ ? "a" : "b";\nconst join = (x, y) => x + y;\nconst value = join("c", pick);'
                ),
                eitherResult(evaluated('ca'), evaluated('cb'))
            );
        });

        test('keeps a call unknown when one of the possible closures has effects', function () {
            assert.strictEqual(
                knownValue('const pick = /x/ ? (v) => v : (v) => compute(v);\nconst value = pick(1);'),
                undefined
            );
        });
    });
});
