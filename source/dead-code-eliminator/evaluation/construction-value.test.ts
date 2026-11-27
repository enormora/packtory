import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function runValue(body: string): EvaluatedValue | undefined {
    const source = createProject().createSourceFile(
        'input.js',
        `const Arrow = function () { return 1; };\nfunction run() { ${body} }\nconst value = run();\nexport {};`
    );
    establishEvaluationEnvironment([ source ], [], resolveRuntimeModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

suite('construction', function () {
    for (
        const [ body, expected ] of [
            [ 'function Point(x) { this.x = x; } return new Point(1).x;', 1 ],
            [ 'function Point() {} Point.prototype.read = function () { return 2; }; return new Point().read();', 2 ],
            [ 'function Point() { return { y: 3 }; } return new Point().y;', 3 ],
            [ 'function Point() { this.z = 4; return 1; } return new Point().z;', 4 ],
            [ 'function Point() { return Symbol(); } return typeof new Point();', 'object' ],
            [ 'function Point() { return Symbol.iterator; } return typeof new Point();', 'object' ],
            [ 'function Point() { return null; } return typeof new Point();', 'object' ],
            [ 'function Point() { return Math; } return new Point() === Math;', true ],
            [ 'function Point() { return () => 1; } return typeof new Point();', 'function' ],
            [ 'function Point() {} Point.prototype = 1; return typeof new Point().toString;', 'function' ],
            [ 'class Holder { field = 5; } return new Holder().field;', 5 ],
            [ 'class Holder { constructor(value) { this.value = value; } } return new Holder(6).value;', 6 ],
            [ 'class Holder { first = 1; second = this.first + 1; } return new Holder().second;', 2 ],
            [ 'class Holder { read() { return 7; } } return new Holder().read();', 7 ],
            [ 'const key = "computed"; class Holder { [key] = 8; } return new Holder().computed;', 8 ],
            [ 'class Holder { empty; } return new Holder().empty;', undefined ],
            [ 'class Holder { constructor() { return { other: 9 }; } } return new Holder().other;', 9 ],
            [ 'class Holder { static count = 1; } return typeof new Holder();', 'object' ],
            [ 'return typeof new (class { #secret() {} static count = 1; read() {} })();', 'object' ],
            [ 'return typeof new (class { #secret() {} ["prototype"]() {} })();', 'object' ],
            [ 'return typeof new (class { #secret() {} static ["other"] = 1; })();', 'object' ],
            [ 'return typeof new (class { #secret() {} static empty; })();', 'object' ],
            [ 'function Point() { return null; } return new Point() === null;', false ],
            [ 'let count = 0; class Holder { [count++] = 1; } new Holder(); new Holder(); return count;', 1 ],
            [ 'let count = 0; class Holder { [count++] = 2; } count = 5; return new Holder()[0];', 2 ],
            [ 'class Holder { get read() { return 1; } field = 2; } return new Holder().field;', 2 ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(runValue(body), evaluated(expected));
        });
    }

    for (
        const body of [
            'const make = () => 1; new make(); return 1;',
            'const make = async function () {}; new make(); return 1;',
            'const make = function* () {}; new make(); return 1;',
            'function Point() { compute(); } new Point(); return 1;',
            'function Point() { return compute; } new Point(); return 1;',
            'function Point(x) { this.x = x; } return new Point(...[ 1 ]).x;',
            'function Point(x) { this.x = x; } return new Point(compute()).x;',
            'class Holder { #secret = 1; } new Holder(); return 1;',
            'class Holder { field = compute(); } new Holder(); return 1;',
            'class Holder { constructor() { compute(); } } new Holder(); return 1;',
            'return typeof new Arrow().toString;',
            'class Base {} class Holder extends Base {} return typeof new Holder();',
            'function Point() { return (() => 1).name; } new Point(); return 1;',
            'return typeof new (class { #secret() {} static ["prototype"] = 1; })();',
            'return typeof new (class { #secret() {} [compute()]() {} })();',
            'return typeof new (class { #secret() {} static ["prototype"] = 1; })();',
            'return typeof new (class { #secret() {} [compute()]() {} })();'
        ]
    ) {
        test(`leaves ${body} unknown`, function () {
            assert.strictEqual(runValue(body), undefined);
        });
    }
});
