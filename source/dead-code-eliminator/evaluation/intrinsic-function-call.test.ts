import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function runValue(body: string): EvaluatedValue | undefined {
    const prelude = 'const capturedArray = (() => { const items = [ 1 ]; return () => items; })();';
    return functionBodyValue(prelude, `const sharedArray = capturedArray(); ${body}`);
}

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
        assert.strictEqual(functionBodyValue('Array.prototype.push = replacement;', 'return [].push(1);'), undefined);
    });
});
