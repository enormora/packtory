import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveProjectModule } from '../../test-libraries/project-module-resolver.ts';
import type { AbstractValue } from './abstract-value.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated } from './primitive-value.ts';

function knownValue(content: string, fileName: string): AbstractValue | undefined {
    const source = createProject().createSourceFile(fileName, content);
    establishEvaluationEnvironment([ source ], resolveProjectModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).knownValue(expression);
}

function moduleValue(content: string): AbstractValue | undefined {
    return knownValue(`${content}\nconst value = run();\nexport {};`, 'input.js');
}

suite('object literal evaluation', function () {
    for (
        const [ body, expected ] of [
            [ 'const base = { x: 1 }; const o = { __proto__: base }; o.x = 2; return o.x + base.x * 10;', 12 ],
            [ 'const o = { __proto__: null }; o.a = 1; return o.a;', 1 ],
            [ 'const o = { __proto__: 5 }; o.a = 1; return o.a;', 1 ],
            [ 'const o = { v: 0, set x(n) { this.v = n; } }; o.x = 5; return o.v;', 5 ],
            [ 'const o = { get x() { return this.y; }, set x(n) { this.y = n; }, y: 1 }; o.x = 7; return o.x;', 7 ],
            [ 'const o = { set x(n) { this.y = n; }, get x() { return this.y; } }; o.x = 8; return o.x;', 8 ],
            [ 'const o = { ...[ 4 ] }; return o[0] + typeof o.length;', '4undefined' ],
            [ "const o = { ...5, ...true, ...null, ...undefined, ...'' }; return o.a;", undefined ],
            [ 'const o = {}; o.a = 1; o.a = 2; return o.a;', 2 ],
            [ 'const base = { set x(n) { this.v = n; } }; const o = { __proto__: base }; o.x = 3; return o.v;', 3 ],
            [ 'const a = {}; a.x = 1; return { ...a }.x;', 1 ],
            [ 'return { ...{ get a() { return 1; } } }.a;', 1 ],
            [ 'return [ , 1 ][0];', undefined ],
            [ 'const set = new Set(); set.added = 1; return set.added;', 1 ],
            [ 'const target = {}; target.a = 1; return "a" in target;', true ],
            [ 'return new Set()[0];', undefined ],
            [ 'return typeof [ 1 ].map;', 'function' ],
            [ 'return ({ __proto__: null }).toString;', undefined ],
            [
                'const o = { m() { function inner() { return this; } return inner() === undefined; } }; return o.m();',
                true
            ],
            [ 'const o = { v: 4, m() { const read = () => this.v; return read(); } }; return o.m();', 4 ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(moduleValue(`function run() { ${body} }`), evaluated(expected));
        });
    }

    for (
        const body of [
            'const o = {}; o.__proto__ = null; return 1;',
            'const o = { get x() { return 1; } }; o.x = 2; return o.x;',
            "const o = { ...'ab' }; return 1;",
            'const o = { __proto__: () => 1 }; return 1;',
            'const set = new Set([ 1 ]); set.added = 1; return 1;',
            'return { ...{ a: 1, get b() { return compute(); } } };',
            'return typeof [ 1 ].flat;',
            'return new Set([ 1 ])[0];',
            'const {} = null; return 1;'
        ]
    ) {
        test(`keeps ${body} unknown`, function () {
            assert.strictEqual(moduleValue(`function run() { ${body} }`), undefined);
        });
    }

    test('leaves this unknown in a plain call inside a script', function () {
        assert.strictEqual(
            knownValue('const read = function () { return this; };\nconst value = read();', 'script.js'),
            undefined
        );
    });

    for (
        const member of [
            '__defineGetter__',
            '__defineSetter__',
            '__lookupGetter__',
            '__lookupSetter__',
            '__proto__',
            'constructor',
            'toLocaleString'
        ]
    ) {
        test(`keeps the inherited Object.prototype member ${member} unknown`, function () {
            assert.strictEqual(moduleValue(`function run() { return typeof ({}).${member}; }`), undefined);
        });
    }

    suite('built-in methods', function () {
        for (
            const read of [
                ...[ 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toString', 'valueOf' ].map(
                    function (member) {
                        return `({}).${member}`;
                    }
                ),
                '[ 1 ].toString',
                '({ __proto__: 5 }).toString'
            ]
        ) {
            test(`reads the built-in method ${read}`, function () {
                assert.deepStrictEqual(moduleValue(`function run() { return typeof ${read}; }`), evaluated('function'));
            });
        }
    });

    for (
        const [ patch, read ] of [
            [ 'Object.prototype.extra = 1;', '({}).extra' ],
            [ 'Array.prototype[0] = 1;', '[ , 1 ][0]' ],
            [ 'Object.prototype[0] = 1;', '[ , 1 ][0]' ]
        ]
    ) {
        test(`does not read through a patched prototype: ${patch}`, function () {
            assert.strictEqual(moduleValue(`${patch}\nfunction run() { return ${read}; }`), undefined);
        });
    }
});
