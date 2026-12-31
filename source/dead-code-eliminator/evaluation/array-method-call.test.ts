import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

const capturedArray = 'const capturedArray = (() => { const items = [ 1 ]; return () => items; })();';

function runValue(body: string): EvaluatedValue | undefined {
    return functionBodyValue('', body);
}

suite('array methods', function () {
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
                'const values = []; values.push(compute()); return 1;',
                'const values = []; values.length = 0; return 1;',
                'const values = []; values.named = 1; return 1;'
            ]
        ) {
            test(`leaves ${body} unknown`, function () {
                assert.strictEqual(runValue(body), undefined);
            });
        }

        test('leaves push on a captured array unknown', function () {
            assert.strictEqual(functionBodyValue(capturedArray, 'capturedArray().push(1); return 1;'), undefined);
        });

        test('leaves push unknown once the bundle replaces it', function () {
            assert.strictEqual(
                functionBodyValue('Array.prototype.push = replacement;', 'return [].push(1);'),
                undefined
            );
        });
    });

    suite('map', function () {
        for (
            const [ body, expected ] of [
                [ 'return [ 1, 2 ].map((value) => value * 2)[1];', 4 ],
                [ 'return [ 1, 2 ].map((value, index) => index)[1];', 1 ],
                [ 'const values = [ 1 ]; return values.map((value, index, array) => array === values)[0];', true ],
                [ 'return [ 1 ].map(function () { return this.base; }, { base: 3 })[0];', 3 ],
                [ 'return [ , 1 ].map(() => 2)[0];', undefined ],
                [ 'return 0 in [ , 1 ].map(() => 2);', false ],
                [ 'return [].map(() => 1).length;', 0 ],
                [ 'let count = 0; [ 1, 2 ].map(() => count++); return count;', 2 ],
                [
                    'const values = [ 1, 2 ]; return values.map((value) => { values.push(3); return value; }).length;',
                    2
                ]
            ] as const
        ) {
            test(`evaluates ${body}`, function () {
                assert.deepStrictEqual(runValue(body), evaluated(expected));
            });
        }

        for (
            const body of [
                'return [ 1 ].map(1).length;',
                'return [].map(1).length;',
                'return [].map().length;',
                'return [ 1 ].map(() => compute()).length;',
                'return Array.prototype.map.call(1, (value) => value).length;',
                'return Array.prototype.map.call({}, (value) => value).length;',
                'const map = [].map; return map(() => 1).length;',
                'return Array.prototype.map.call({ length: 1, 0: 1 }, (value) => value).length;',
                'const values = [ 1 ]; Object.defineProperty(values, "0", { get() { return compute(); } }); ' +
                'return values.map(() => 1)[0];'
            ]
        ) {
            test(`leaves ${body} unknown`, function () {
                assert.strictEqual(runValue(body), undefined);
            });
        }

        test('leaves map on a captured array unknown', function () {
            assert.strictEqual(
                functionBodyValue(
                    capturedArray,
                    'return Array.prototype.map.call(capturedArray(), (value) => value).length;'
                ),
                undefined
            );
        });

        test('leaves map unknown once the bundle adds an inherited index', function () {
            assert.strictEqual(
                functionBodyValue('Array.prototype[0] = 1;', 'return [ , ].map(() => 2).length;'),
                undefined
            );
        });
    });
});
