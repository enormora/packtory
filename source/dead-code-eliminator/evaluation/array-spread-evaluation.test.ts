import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated } from './primitive-value.ts';

suite('array spread evaluation', function () {
    for (
        const [ body, expected ] of [
            [ 'return 0 in [ ...[ , 1 ] ];', evaluated(true) ],
            [ 'return [ ...[ , 1 ] ][1];', evaluated(1) ],
            [ 'return [ ...[ compute() ] ].length;', undefined ]
        ] as const
    ) {
        test(`spreads nested array literals: ${body}`, function () {
            assert.deepStrictEqual(functionBodyValue('', body), expected);
        });
    }
});
