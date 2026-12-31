import assert from 'node:assert';
import { suite, test } from 'mocha';
import { isNonEmpty } from './non-empty.ts';

suite('non-empty lists', function () {
    for (
        const [ elements, expected ] of [
            [ [], false ],
            [ [ undefined ], true ],
            [ [ 'first', 'second' ], true ]
        ] as const
    ) {
        test(`isNonEmpty() returns ${expected} for ${elements.length} elements`, function () {
            assert.strictEqual(isNonEmpty(elements), expected);
        });
    }
});
