import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';
import { createSourceEvaluation } from './constant-evaluation.ts';
import { establishEvaluationEnvironment } from './evaluation-environment-establishment.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function runValue(body: string): EvaluatedValue | undefined {
    const prelude = 'const captured = (() => { const state = { a: 1 }; return () => state; })();';
    const content =
        `${prelude}\nfunction run() { const shared = captured(); ${body} }\nconst value = run();\nexport {};`;
    const source = createProject().createSourceFile('input.js', content);
    establishEvaluationEnvironment([ source ], [], resolveRuntimeModule);
    const expression = source.getVariableDeclarationOrThrow('value').getInitializerOrThrow();
    return createSourceEvaluation(source).primitiveValue(expression);
}

suite('object reflection', function () {
    for (
        const [ body, expected ] of [
            [ 'const target = {}; Object.defineProperty(target, "a", { value: 1 }); return target.a;', 1 ],
            [ 'const target = {}; return Object.defineProperty(target, "a", { value: 1 }) === target;', true ],
            [
                'const target = {}; Object.defineProperty(target, "a", { value: 1 }); return { ...target }.a;',
                undefined
            ],
            [
                'const target = {}; Object.defineProperty(target, "a", { value: 1, enumerable: true }); return { ...target }.a;',
                1
            ],
            [
                'const target = {}; Object.defineProperty(target, "a", { value: 1, writable: true }); target.a = 2; return target.a;',
                2
            ],
            [
                'const target = {}; Object.defineProperty(target, "a", { value: 1, configurable: true, enumerable: true }); ' +
                'Object.defineProperty(target, "a", { value: 2 }); return { ...target }.a;',
                2
            ],
            [ 'const target = {}; Object.defineProperty(target, "a", { get() { return 3; } }); return target.a;', 3 ],
            [
                'const target = {}; Object.defineProperty(target, "a", { get() { return 4; }, configurable: true }); ' +
                'Object.defineProperty(target, "a", { set(value) {} }); return target.a;',
                4
            ],
            [
                'const target = {}; Object.defineProperty(target, "a", { get: undefined }); return target.a;',
                undefined
            ],
            [
                'const target = {}; Object.defineProperty(target, Symbol.iterator, { value: 5 }); return target[Symbol.iterator];',
                5
            ],
            [
                'const target = {}; Object.defineProperty(target, "a", { value: 6, __proto__: { enumerable: true } }); return { ...target }.a;',
                6
            ],
            [ 'return Object.getPrototypeOf({}) === Object.prototype;', true ],
            [ 'return Object.getPrototypeOf([]) === Array.prototype;', true ],
            [ 'return Object.getPrototypeOf(() => 1) === Function.prototype;', true ],
            [ 'return Object.getPrototypeOf({ __proto__: null });', null ],
            [ 'class Holder {} return Object.getPrototypeOf(new Holder()) === Holder.prototype;', true ],
            [ 'return Object.getOwnPropertyDescriptor({ a: 1 }, "a").value;', 1 ],
            [ 'return Object.getOwnPropertyDescriptor({ a: 1 }, "a").writable;', true ],
            [ 'return Object.getOwnPropertyDescriptor({ a: 1 }, "a").enumerable;', true ],
            [ 'return Object.getOwnPropertyDescriptor({ a: 1 }, "a").configurable;', true ],
            [ 'return typeof Object.getOwnPropertyDescriptor({ get a() { return 1; } }, "a").get;', 'function' ],
            [ 'return Object.getOwnPropertyDescriptor({ get a() { return 1; } }, "a").set;', undefined ],
            [ 'return Object.getOwnPropertyDescriptor({}, "a");', undefined ],
            [ 'return Object.getOwnPropertyDescriptor({ set a(value) {} }, "a").get;', undefined ],
            [
                'const target = {}; Object.defineProperty(target, "a", { get() { return 1; }, configurable: true }); ' +
                'Object.defineProperty(target, "a", { writable: true }); return target.a;',
                undefined
            ],
            [ 'return Object.prototype.hasOwnProperty.call({ a: 1 }, "a");', true ],
            [ 'return Object.prototype.hasOwnProperty.call({ a: 1 }, "b");', false ],
            [ 'return ({ a: 1 }).hasOwnProperty("a");', true ],
            [ 'return Object.hasOwn({ a: 1 }, "a");', true ],
            [ 'function read(extra) { return this.base + extra; } return read.call({ base: 1 }, 2);', 3 ],
            [ 'return BigInt("12");', 12n ],
            [ 'return (new RegExp("a"), 7);', 7 ],
            [ 'return (new RegExp("a", "g"), 8);', 8 ],
            [ 'return (new RegExp(1), 9);', 9 ],
            [ 'return typeof new RegExp("a");', 'object' ],
            [ 'return typeof { ...new RegExp("a") };', 'object' ],
            [ 'return typeof BigInt;', 'function' ],
            [ 'return BigInt(12);', 12n ],
            [
                'const target = {}; Object.defineProperty(target, "a", { value: 10, __proto__: null }); return target.a;',
                10
            ],
            [
                'const target = {}; Object.defineProperty(target, "a", { set(value) { this.b = value; } }); target.a = 2; return target.b;',
                2
            ],
            [ 'return typeof Object.getOwnPropertyDescriptor({ a: 1 }, "a").toString;', 'function' ],
            [ 'return typeof Object.getOwnPropertyDescriptor({ set a(value) {} }, "a").set;', 'function' ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(runValue(body), evaluated(expected));
        });
    }

    for (
        const name of [
            'MAX_SAFE_INTEGER',
            'MIN_SAFE_INTEGER',
            'MAX_VALUE',
            'MIN_VALUE',
            'EPSILON',
            'POSITIVE_INFINITY',
            'NEGATIVE_INFINITY'
        ] as const
    ) {
        test(`reads Number.${name}`, function () {
            assert.deepStrictEqual(runValue(`return Number.${name};`), evaluated(Number[name]));
        });
    }

    for (
        const body of [
            'const target = {}; Object.defineProperty(target, "a", { value: 1 }); target.a = 2; return target.a;',
            'const target = {}; Object.defineProperty(target, "a", { value: 1 }); Object.defineProperty(target, "a", { value: 2 }); return 1;',
            'const target = {}; Object.defineProperty(target, "a", { get() {}, value: 1 }); return 1;',
            'const target = {}; Object.defineProperty(target, "a", { enumerable: {} }); return 1;',
            'const target = {}; Object.defineProperty(target, "a", { writable: {} }); return 1;',
            'const target = {}; Object.defineProperty(target, compute(), { value: 1 }); return 1;',
            'const target = {}; Object.defineProperty(target, Symbol.for("a"), { value: 1 }); return 1;',
            'const target = {}; Object.defineProperty(target, "a", compute()); return 1;',
            'Object.defineProperty(1, "a", { value: 1 }); return 1;',
            'Object.defineProperty(shared, "b", { value: 1 }); return 1;',
            'Object.defineProperty({}, "a", shared); return 1;',
            'Object.defineProperty({}, "a", 1); return 1;',
            'return Object.getPrototypeOf(new Set());',
            'return Object.getPrototypeOf(shared) === Object.prototype;',
            'const target = {}; Object.defineProperty(target, "a", { value: 1, __proto__: shared }); return target.a;',
            'const target = {}; Object.defineProperty(target, "a", { get value() { return compute(); } }); return target.a;',
            'const target = {}; Object.defineProperty(target, "a", { value: 1, __proto__: new Set() }); return target.a;',
            'const target = {}; Object.defineProperty(target, "a", [ 1 ]); return target.a;',
            'return Object.getPrototypeOf(1);',
            'return Object.getOwnPropertyDescriptor(shared, "a");',
            'return Object.getOwnPropertyDescriptor({}, {});',
            'return Object.hasOwn({}, {});',
            'function read() { return 1; } const call = read.call; return call();',
            'const own = Object.prototype.hasOwnProperty; return own("a");',
            'return Object.prototype.hasOwnProperty.call(shared, "a");',
            'return Object.hasOwn({}, compute());',
            'function read() { return this.base; } return read.call();',
            'return BigInt(1.5);',
            'return BigInt({});',
            'return (new RegExp("("), 1);',
            'return (new RegExp("a", "g", "x"), 1);',
            'return (new RegExp({}), 1);',
            'return (new RegExp(compute()), 1);',
            'return (new RegExp(), 1);',
            'return (new RegExp("a", undefined), 1);',
            'return BigInt("x");',
            'const target = {}; Object.defineProperty(target, "a", { get: 1 }); return 1;',
            'const target = {}; Object.defineProperty(target, "a", { set: 1 }); return 1;',
            'const target = {}; Object.defineProperty(target, "a", { configurable: {} }); return 1;',
            'const target = {}; Object.defineProperty(target, "a", { get() {}, writable: true }); return 1;',
            'const target = {}; Object.defineProperty(target, Math, { value: 1 }); return 1;'
        ]
    ) {
        test(`leaves ${body} unknown`, function () {
            assert.strictEqual(runValue(body), undefined);
        });
    }
});
