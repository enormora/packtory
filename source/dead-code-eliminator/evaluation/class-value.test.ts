import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveProjectModule } from '../../test-libraries/project-module-resolver.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function moduleRunValue(prelude: string, body: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile(
        'input.js',
        `${prelude}\nfunction run() { ${body} }\nconst value = run();\nexport {};`
    );
    establishEvaluationEnvironment([ source ], resolveProjectModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

function runValue(body: string): EvaluatedValue | undefined {
    return moduleRunValue('const Arrow = () => 1;', body);
}

suite('class values', function () {
    for (
        const [ body, expected ] of [
            [ 'class Holder {} return typeof Holder;', 'function' ],
            [ 'class Holder {} return Holder.name;', 'Holder' ],
            [ 'class Holder { constructor(first, second = 1) {} } return Holder.length;', 1 ],
            [ 'class Holder {} return Holder.length;', 0 ],
            [ 'class Holder {} return Holder.prototype.constructor === Holder;', true ],
            [ 'class Holder { read() { return 1; } } return Holder.prototype.read();', 1 ],
            [ 'class Holder { static read() { return 2; } } return Holder.read();', 2 ],
            [ 'class Holder { static get read() { return 3; } } return Holder.read;', 3 ],
            [ 'class Holder { static set write(value) {} } return Holder.write;', undefined ],
            [ 'class Holder { static get read() { return 4; } static set read(value) {} } return Holder.read;', 4 ],
            [ 'class Holder { static set read(value) {} static get read() { return 5; } } return Holder.read;', 5 ],
            [ 'class Holder { static first = 4; static second = this.first + 1; } return Holder.second;', 5 ],
            [ 'class Holder { static empty; } return Holder.empty;', undefined ],
            [ 'class Holder { static { this.created = 6; } } return Holder.created;', 6 ],
            [ 'class Holder { field = compute; } return typeof Holder;', 'function' ],
            [ 'class Holder extends null {} return typeof Holder.prototype.toString;', 'undefined' ],
            [ 'class Holder extends Object {} return typeof Holder.prototype.toString;', 'function' ],
            [ 'class Base { read() { return 7; } } class Holder extends Base {} return Holder.prototype.read();', 7 ],
            [ 'class Base { static read() { return 8; } } class Holder extends Base {} return Holder.read();', 8 ],
            [
                'function Base() {} Base.prototype.read = function () { return 9; }; ' +
                'class Holder extends Base {} return Holder.prototype.read();',
                9
            ],
            [ 'class Holder { static name() { return 10; } } return Holder.name();', 10 ],
            [ 'const Holder = class {}; return typeof Holder.prototype;', 'object' ],
            [ 'const Holder = class Named {}; return Holder.name;', 'Named' ],
            [ 'class Holder { "quoted"() { return 11; } } return Holder.prototype.quoted();', 11 ],
            [ 'const Holder = class { #secret() {} }; return (Holder, 12);', 12 ],
            [ 'const Holder = class { #secret() {} static field = 1; }; return (Holder, 13);', 13 ],
            [ 'const Holder = class { #secret() {} ["key"]() {} }; return (Holder, 14);', 14 ],
            [ 'class Holder {} return typeof Holder.prototype.toString;', 'function' ],
            [ 'class Holder {} return { ...Holder }.length;', undefined ],
            [ 'class Holder { read() {} } return typeof { ...Holder.prototype }.read;', 'undefined' ],
            [ 'class Holder { get read() { return 1; } } return { ...Holder.prototype }.read;', undefined ],
            [ 'class Holder {} Holder = 15; return Holder;', 15 ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(runValue(body), evaluated(expected));
        });
    }

    for (
        const body of [
            'const Holder = class {}; return Holder.name;',
            'class Holder extends Error {} return typeof Holder.prototype.toString;',
            'class Holder extends 1 {} return 1;',
            'class Holder extends ({}) {} return 1;',
            'class Holder extends compute() {} return 1;',
            'class Holder { static prototype() {} } return 1;',
            'class Holder { static prototype = 1; } return 1;',
            'class Holder { [compute()]() {} } return 1;',
            'class Holder { [compute()] = 1; } return 1;',
            'class Holder { static [compute()] = 1; } return 1;',
            'class Holder { #secret() {} } return 1;',
            'class Holder { #secret = 1; } return 1;',
            'class Holder { static field = compute(); } return 1;',
            'class Holder { static { compute(); } } return 1;',
            'class Holder { static { return; } } return 1;',
            '@decorate class Holder {} return 1;',
            'class Holder { @decorate read() {} } return 1;',
            'class Holder { @decorate field = 1; } return 1;',
            'class Holder {} Holder(); return 1;',
            'class Holder extends Arrow {} return 1;',
            'const Holder = class {}; return typeof Holder.name;',
            'const Holder = class { #secret() {} }; return typeof Holder;',
            'class Holder {} Holder.length = 3; return Holder.length;',
            'class Holder {} Holder.prototype = {}; return 1;',
            'class Holder {} return typeof { ...Holder.prototype }.constructor;',
            'const Local = () => 1; class Holder extends Local {} return 1;',
            'const Holder = class { static field = compute(); }; return 1;'
        ]
    ) {
        test(`leaves ${body} unknown`, function () {
            assert.strictEqual(runValue(body), undefined);
        });
    }

    test('leaves a parent without a known prototype unknown', function () {
        assert.strictEqual(
            moduleRunValue(
                'Function.prototype.prototype = 1;',
                'const Local = () => 1; class Holder extends Local {} return 1;'
            ),
            undefined
        );
    });
});
