import assert from 'node:assert';
import { suite, test } from 'mocha';
import { functionBodyValue } from '../../test-libraries/function-body-evaluation.ts';
import { evaluated } from './primitive-value.ts';

suite('optional calls', function () {
    for (
        const [ body, expected ] of [
            [ 'const memo = undefined; memo?.attach(1); return 1;', evaluated(1) ],
            [ 'let count = 0; const memo = null; memo?.attach(count++); return count;', evaluated(0) ],
            [ 'const config = {}; const memo = config.cache; return memo?.attach(1);', evaluated(undefined) ],
            [ 'const read = undefined; return read?.(1);', evaluated(undefined) ],
            [ 'const memo = undefined; return memo?.["attach"](1);', evaluated(undefined) ],
            [ 'const memo = { attach(value) { return value; } }; return memo?.attach(2);', evaluated(2) ],
            [ 'const read = (value) => value; return read?.(3);', evaluated(3) ]
        ] as const
    ) {
        test(`evaluates ${body}`, function () {
            assert.deepStrictEqual(functionBodyValue('', body), expected);
        });
    }

    for (
        const body of [
            'return compute()?.attach(1);',
            'const memo = undefined; return memo.attach(1);',
            'const memo = { inner: undefined }; return memo.inner?.attach(1);',
            'const memo = { attach: undefined }; return memo.attach?.(4);'
        ]
    ) {
        test(`leaves ${body} unknown`, function () {
            assert.strictEqual(functionBodyValue('', body), undefined);
        });
    }
});
