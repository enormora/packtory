import assert from 'node:assert';
import { suite, test } from 'mocha';
import { formatFailedReleaseChecks } from './failed-release-checks.ts';

suite('failed-release-checks', function () {
    test('lists every failed check with its reason and address', function () {
        assert.strictEqual(
            formatFailedReleaseChecks(12, [
                { address: 'https://run/mutation', name: 'Mutation testing', reason: 'failure' },
                { address: 'https://run/lint', name: 'Lint', reason: 'cancelled' }
            ]),
            [
                'Release CI failed for release PR #12:',
                '- Mutation testing: failure (https://run/mutation)',
                '- Lint: cancelled (https://run/lint)'
            ]
                .join('\n')
        );
    });

    test('omits an unknown address', function () {
        assert.strictEqual(
            formatFailedReleaseChecks(12, [ { address: undefined, name: 'Lint', reason: 'failure' } ]),
            'Release CI failed for release PR #12:\n- Lint: failure'
        );
    });
});
