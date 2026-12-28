import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

const captured = [
    'const capturedObject = (() => { const state = { a: 1 }; return () => state; })();',
    'const capturedArray = (() => { const items = [ 1 ]; return () => items; })();'
]
    .join('\n');

function runValue(body: string): EvaluatedValue | undefined {
    return functionBodyValue(
        captured,
        `const shared = capturedObject(); const sharedArray = capturedArray(); ${body}`
    );
}

suite('iteration statements', function () {
    for (
        const [ body, expected ] of [
            [ 'let total = 0; for (const value of [ 1, 2, 3 ]) { total += value; } return total;', 6 ],
            [
                'let count = 0; for (const value of [ , 1 ]) { count += value === undefined ? 1 : 0; } return count;',
                1
            ],
            [ 'for (const value of [ 1, 2 ]) { return value; } return 0;', 1 ],
            [ 'for (const value of []) { return 1; } return 2;', 2 ],
            [
                'let total = 0; for (const value of [ 1, 2, 3 ]) { if (value === 2) break; total += value; } return total;',
                1
            ],
            [
                'let total = 0; for (const value of [ 1, 2, 3 ]) { if (value === 2) continue; total += value; } return total;',
                4
            ],
            [ 'let total = 0; for (let value of [ 1 ]) { value += 1; total = value; } return total;', 2 ],
            [ 'let first; for (const value of [ 1, 2 ]) { if (value === 1) first = () => value; } return first();', 1 ],
            [ 'let total = 0; for (const { a } of [ { a: 1 }, { a: 2 } ]) { total += a; } return total;', 3 ],
            [
                'const values = [ 1, 2 ]; let total = 0; for (const value of values) { values[1] = 5; total += value; } return total;',
                6
            ],
            [ 'let keys = ""; for (const key in { a: 1, b: 2 }) { keys += key; } return keys;', 'ab' ],
            [ 'let keys = ""; for (const key in { b: 1, 1: 2, a: 3 }) { keys += key; } return keys;', '1ba' ],
            [ 'let keys = ""; for (const key in { __proto__: { b: 1 }, a: 1 }) { keys += key; } return keys;', 'ab' ],
            [ 'let keys = ""; for (const key in { __proto__: { a: 1 }, a: 2 }) { keys += key; } return keys;', 'a' ],
            [
                'const own = { __proto__: { a: 1 } }; Object.defineProperty(own, "a", { value: 2 }); ' +
                'let keys = ""; for (const key in own) { keys += key; } return keys;',
                ''
            ],
            [
                'const target = {}; Object.defineProperty(target, "a", { value: 1 }); ' +
                'let keys = ""; for (const key in target) { keys += key; } return keys;',
                ''
            ],
            [ 'let keys = ""; for (const key in [ 5, 6 ]) { keys += key; } return keys;', '01' ],
            [ 'let keys = ""; for (const key in { __proto__: null, a: 1 }) { keys += key; } return keys;', 'a' ],
            [ 'function read() {} let keys = ""; for (const key in read) { keys += key; } return keys;', '' ],
            [ 'for (const key in null) { return 1; } return 2;', 2 ],
            [ 'for (const key in undefined) { return 1; } return 2;', 2 ],
            [ 'let keys = ""; for (const key in { a: 1, b: 2 }) { keys += key; break; } return keys;', 'a' ],
            [
                'const target = { a: 1, b: 2 }; let keys = ""; ' +
                'for (const key in target) { target.b = undefined; keys += key; } return keys;',
                'ab'
            ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(runValue(body), evaluated(expected));
        });
    }

    for (
        const body of [
            'for (const value of shared) {} return 1;',
            'for (const value of sharedArray) {} return 1;',
            'for (const value of "ab") {} return 1;',
            'for (const value of new Set()) {} return 1;',
            'for (const value of compute()) {} return 1;',
            'for (var value of [ 1 ]) {} return 1;',
            'let value; for (value of [ 1 ]) {} return value;',
            'for await (const value of [ 1 ]) {} return 1;',
            'for (const value of [ compute() ]) {} return 1;',
            'for (const value of [ 1 ]) { compute(); } return 1;',
            'for (const { a } of [ 1 ]) {} return 1;',
            'for (const key in compute()) {} return 1;',
            'for (const key in "ab") {} return 1;',
            'for (const key in shared) {} return 1;',
            'for (const key in new Set()) {} return 1;',
            'for (const key in { __proto__: shared }) {} return 1;',
            'for (const key in { [Symbol.iterator]: 1 }) {} return 1;',
            'for (var key in { a: 1 }) {} return 1;',
            'for (const [ a ] of [ [ 1 ] ]) {} return 1;',
            'for (const value of [ 1 ]) { value = 2; } return 1;',
            'for (const value of { length: 1, 0: 2 }) {} return 1;',
            'for (const key in { a: 1, [Symbol.iterator]: 1 }) {} return 1;',
            'for (const key in Math) {} return 1;',
            'const target = { a: 1, b: 2 }; for (const key in target) { delete target.b; } return 1;'
        ]
    ) {
        test(`leaves ${body} unknown`, function () {
            assert.strictEqual(runValue(body), undefined);
        });
    }

    for (
        const [ patch, body ] of [
            [ 'Array.prototype[Symbol.iterator] = replacement;', 'for (const value of [ 1 ]) {} return 1;' ],
            [ 'Array.prototype[0] = 1;', 'for (const value of [ , ]) {} return 1;' ],
            [ 'Object.prototype.extra = 1;', 'for (const key in {}) {} return 1;' ],
            [ 'Array.prototype.extra = 1;', 'for (const key in []) {} return 1;' ],
            [ 'Function.prototype.extra = 1;', 'function read() {} for (const key in read) {} return 1;' ],
            [ 'Object.prototype.extra = 1;', 'for (const key in []) {} return 1;' ],
            [ 'Object.prototype.extra = 1;', 'function read() {} for (const key in read) {} return 1;' ]
        ] as const
    ) {
        test(`leaves ${body} unknown after ${patch}`, function () {
            assert.strictEqual(functionBodyValue(patch, body), undefined);
        });
    }

    test('enumerates keys while unrelated built-ins are patched', function () {
        assert.deepStrictEqual(
            functionBodyValue(
                'Math.extra = 1;',
                'let keys = ""; for (const key in { a: 1 }) { keys += key; } return keys;'
            ),
            evaluated('a')
        );
    });
});
