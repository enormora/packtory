import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveProjectModule } from '../../test-libraries/project-module-resolver.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function evaluatedValue(content: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile('input.js', `${content}\nexport {};`);
    establishEvaluationEnvironment([ source ], resolveProjectModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

suite('function objects', function () {
    for (
        const [ content, expected ] of [
            [ 'const value = (function named(first, second) {}).name;', 'named' ],
            [ 'const value = (function (first, second = 1, third) {}).length;', 1 ],
            [ 'const value = ((first, ...rest) => first).length;', 1 ],
            [
                'function run() { function Make() {} return Make.prototype.constructor === Make; }\nconst value = run();',
                true
            ],
            [
                'function run() { const make = function () {}; return make.prototype.constructor === make; }\nconst value = run();',
                true
            ],
            [ 'const value = (() => 1).prototype;', undefined ],
            [ 'const value = (async function () {}).prototype;', undefined ],
            [ 'const value = ({ method() {} }).method.prototype;', undefined ],
            [ 'const value = typeof (function* () {}).prototype;', 'object' ],
            [ 'function run() { const read = () => 1; read.extra = 2; return read.extra; }\nconst value = run();', 2 ],
            [
                'function run() { const make = function () {}; make.prototype = 3; return make.prototype; }\nconst value = run();',
                3
            ],
            [
                'function run() { const base = 40; function add(input) { return base + input; } return add(2); }\nconst value = run();',
                42
            ],
            [ 'function run() { const holder = undefined; return holder?.value; }\nconst value = run();', undefined ],
            [ 'function run() { const holder = null; return holder?.["value"]; }\nconst value = run();', undefined ],
            [
                'function run() { const holder = { value: 1 }; return holder?.value; }\nconst value = run();',
                1
            ],
            [ 'function run() { function Make() {} return Make.prototype.missing; }\nconst value = run();', undefined ],
            [ 'function run() { function make() {} make = 2; return make; }\nconst value = run();', 2 ],
            [ 'const value = ({ ...function named(first) {} }).length;', undefined ],
            [ 'const value = ({ ...function named(first) {} }).name;', undefined ],
            [ 'const value = ({ ...function named(first) {} }).prototype;', undefined ],
            [ 'const value = typeof { ...(function* () {}).prototype };', 'object' ],
            [ 'const make = function () {};\nconst value = (make.prototype, 1);', 1 ],
            [ 'const value = typeof (() => 1).apply;', 'function' ],
            [ 'const value = typeof (() => 1).bind;', 'function' ],
            [ 'const value = typeof (() => 1).call;', 'function' ]
        ] as const
    ) {
        test(`evaluates ${content}`, function () {
            assert.deepStrictEqual(evaluatedValue(content), evaluated(expected));
        });
    }

    for (
        const content of [
            'const value = typeof (function () {}).name;',
            'const value = typeof (function* () {}).prototype.constructor;',
            'function run() { function Make() {} return { ...Make.prototype }.constructor === Make; }\nconst value = run();',
            'Function.prototype.missing = 1;\nconst value = (() => 1).missing;',
            'Object.prototype.missing = 1;\nconst value = (() => 1).missing;',
            ...[ 'arguments', 'caller' ].map(function (key) {
                return `const value = typeof (() => 1).${key};`;
            }),
            'function run() { const read = () => 1; read.name = "other"; return read.name; }\nconst value = run();',
            'function run() { const read = () => 1; read.length = 3; return 1; }\nconst value = run();',
            'function run() { const holder = undefined; return holder.value; }\nconst value = run();'
        ]
    ) {
        test(`leaves ${content} unknown`, function () {
            assert.strictEqual(evaluatedValue(content), undefined);
        });
    }
});
