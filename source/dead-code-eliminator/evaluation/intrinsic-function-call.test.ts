import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function runValue(body: string): EvaluatedValue | undefined {
    const prelude = [
        'const capturedArray = (() => { const items = [ 1 ]; return () => items; })();',
        'const capturedFunction = (() => { function inner() { return 1; } return () => inner; })();'
    ]
        .join('\n');
    return functionBodyValue(
        prelude,
        `const sharedArray = capturedArray(); const sharedFunction = capturedFunction(); ${body}`
    );
}

suite('intrinsic functions', function () {
    suite('array growth', function () {
        for (
            const [ body, expected ] of [
                [ 'const values = []; values.push(1); return values[0];', 1 ],
                [ 'const values = [ 1 ]; return values.push(2, 3);', 3 ],
                [ 'const values = []; values.push(1, 2); return values[1] + values.length;', 4 ],
                [ 'const values = []; return values.push();', 0 ],
                [ 'const values = [ , ]; values.push(2); return values[1];', 2 ],
                [ 'const values = []; values[2] = 1; return values.length;', 3 ],
                [ 'const values = [ 1, 2, 3 ]; values[0] = 5; return values.length;', 3 ],
                [ 'const values = []; values[1] = 1; return values[0];', undefined ],
                [
                    'const values = []; values.push(1); let total = 0; for (const value of values) { total += value; } ' +
                    'return total;',
                    1
                ],
                [ 'const values = []; return Array.prototype.push.call(values, 1);', 1 ],
                [ 'return typeof [].push;', 'function' ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }

        for (
            const body of [
                'return Array.prototype.push.call({}, 1);',
                'const push = [].push; return push(1);',
                'sharedArray.push(1); return 1;',
                'const values = []; values.push(compute()); return 1;',
                'const values = []; values.length = 0; return 1;',
                'const values = []; values.named = 1; return 1;'
            ]
        ) {
            test(`leaves ${body} unknown`, function () {
                assert.strictEqual(runValue(body), undefined);
            });
        }

        test('leaves push unknown once the bundle replaces it', function () {
            assert.strictEqual(
                functionBodyValue('Array.prototype.push = replacement;', 'return [].push(1);'),
                undefined
            );
        });
    });

    suite('bound functions', function () {
        for (
            const [ body, expected ] of [
                [ 'function read() { return this.base; } return read.bind({ base: 1 })();', 1 ],
                [ 'function add(a, b) { return a + b; } return add.bind(undefined, 1)(2);', 3 ],
                [
                    'function add(a, b, c) { return a + b + c; } return add.bind(undefined, 1).bind(undefined, 2)(3);',
                    6
                ],
                [ 'function read() { return this.base; } return read.bind({ base: 1 }).bind({ base: 2 })();', 1 ],
                [ 'function read() { return this.base; } return read.bind({ base: 1 }).call({ base: 2 });', 1 ],
                [ 'const read = () => typeof this; return read.bind({})();', 'undefined' ],
                [ 'function read() { return typeof this; } return read.bind()();', 'undefined' ],
                [ 'function read() {} return read.bind().name;', 'bound read' ],
                [ 'function read() {} return read.bind().bind().name;', 'bound bound read' ],
                [ 'function read(a, b) {} return read.bind(undefined, 1).length;', 1 ],
                [ 'function read(a) {} return read.bind(undefined, 1, 2).length;', 0 ],
                [ 'function read() {} return typeof read.bind();', 'function' ],
                [ 'function read() {} return read.bind() === read.bind();', false ],
                [
                    'function read() {} Object.defineProperty(read, "name", { value: 1 }); return read.bind().name;',
                    'bound '
                ],
                [
                    'function read() {} Object.defineProperty(read, "length", { value: "x" }); return read.bind().length;',
                    0
                ],
                [
                    'function read() {} Object.defineProperty(read, "length", { value: 1 / 0 }); ' +
                    'return read.bind().length;',
                    Number.POSITIVE_INFINITY
                ],
                [
                    'function read() {} Object.defineProperty(read, "length", { value: 0 / 0 }); return read.bind().length;',
                    0
                ],
                [
                    'function read() {} Object.defineProperty(read, "length", { value: 2.7 }); ' +
                    'return read.bind(undefined, 1).length;',
                    1
                ],
                [
                    'function read() {} Object.defineProperty(read, "length", { value: -3 }); return read.bind().length;',
                    0
                ],
                [
                    'function read() {} Object.defineProperty(read, "length", { value: 5n }); return read.bind().length;',
                    0
                ],
                [
                    'function read() {} const descriptor = Object.getOwnPropertyDescriptor(read.bind(), "name"); ' +
                    'return descriptor.writable || descriptor.enumerable || !descriptor.configurable;',
                    false
                ],
                [
                    'function read() {} const descriptor = Object.getOwnPropertyDescriptor(read.bind(), "length"); ' +
                    'return descriptor.writable || descriptor.enumerable || !descriptor.configurable;',
                    false
                ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }

        for (
            const body of [
                'return (function () {}).bind().name;',
                'return typeof (function () {}).bind().name;',
                'function read() {} Object.defineProperty(read, "length", { value: (function () {}).name }); ' +
                'return typeof read.bind().length;',
                'function Point() { return { x: 1 }; } const Bound = Point.bind(); return new Bound().x;',
                'function read() {} Object.defineProperty(read, "length", { value: (function () {}).name }); ' +
                'return read.bind().length;',
                'function Point() { this.x = 1; } const Bound = Point.bind(); return new Bound().x;',
                'return Math.max.bind()(1);',
                'class Holder {} return typeof Holder.bind();',
                'const bind = Function.prototype.bind; return typeof bind();',
                'return typeof sharedFunction.bind();',
                'function read() {} Object.defineProperty(read, "name", { get() { return compute(); } }); ' +
                'return typeof read.bind();',
                'function read() {} Object.defineProperty(read, "length", { get() { return compute(); } }); ' +
                'return typeof read.bind();'
            ]
        ) {
            test(`leaves ${body} unknown`, function () {
                assert.strictEqual(runValue(body), undefined);
            });
        }
    });
});
