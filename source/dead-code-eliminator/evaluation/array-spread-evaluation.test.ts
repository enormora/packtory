import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated } from './primitive-value.ts';

suite('array spread evaluation', function () {
    for (
        const [ body, expected ] of [
            [ 'return 0 in [ ...[ , 1 ] ];', evaluated(true) ],
            [ 'return [ ...[ , 1 ] ][1];', evaluated(1) ],
            [ 'return [ ...[ compute() ] ].length;', undefined ],
            [ 'const values = [ 1, 2 ]; return [ ...values ][1];', evaluated(2) ],
            [ 'const values = [ 1, , 3 ]; return 1 in [ ...values ];', evaluated(true) ],
            [ 'const values = []; values.push(1); return [ ...values, 2 ].length;', evaluated(2) ],
            [ 'return [ ...new Set() ].length;', undefined ],
            [
                'const values = [ 1, 2 ]; Object.defineProperty(values, "1", { get() { return compute(); } }); ' +
                'return [ ...values ].length;',
                undefined
            ],
            [
                'const values = [ 1 ]; Object.defineProperty(values, "0", { get() { return compute(); } }); ' +
                'return [ ...values ].length;',
                undefined
            ]
        ] as const
    ) {
        test(`evaluates the spread in ${body}`, function () {
            assert.deepStrictEqual(functionBodyValue('', body), expected);
        });
    }

    test('leaves the spread of an array from an earlier evaluation unknown', function () {
        const prelude = 'const captured = (() => { const items = [ 1 ]; return () => items; })();';
        assert.strictEqual(functionBodyValue(prelude, 'return [ ...captured() ].length;'), undefined);
    });
});
