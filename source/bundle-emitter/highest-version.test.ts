import assert from 'node:assert';
import { suite, test } from 'mocha';
import { highestVersion } from './highest-version.ts';

suite('highest version', function () {
    for (
        const [ description, first, later, expected ] of [
            [ 'the only version', '1.2.3', [], '1.2.3' ],
            [ 'a later version', '1.2.3', [ '1.2.4', '1.10.0', '1.9.0' ], '1.10.0' ],
            [ 'the first version', '2.0.0', [ '1.9.9' ], '2.0.0' ]
        ] as const
    ) {
        test(`selects ${description}`, function () {
            assert.strictEqual(highestVersion(first, later), expected);
        });
    }

    test('rejects an invalid version', function () {
        assert.throws(function () {
            highestVersion('1.2.3', [ 'not-semver' ]);
        }, /^Error: Registry returned an invalid version "not-semver" for staged publishing$/u);
    });
});
