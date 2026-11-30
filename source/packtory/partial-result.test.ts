import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import type { ConfigurationError, PartialError } from './operation-failures.ts';
import {
    mapResolvePartialFailure,
    partialFailureMessages,
    succeededResultsFrom
} from './partial-result.ts';

suite('partial-result', function () {
    test('succeededResultsFrom returns ok results unchanged', function () {
        const result = Result.ok<readonly string[], ConfigurationError>([ 'a', 'b' ]);

        assert.deepStrictEqual(succeededResultsFrom(result), [ 'a', 'b' ]);
    });

    test('succeededResultsFrom returns succeeded items from partial failures', function () {
        const result = Result.err<
            readonly string[],
            PartialError<string> & { readonly type: 'partial'; }
        >({
            type: 'partial',
            succeeded: [ 'a' ],
            skipped: [],
            failures: [ new Error('publish failed') ]
        });

        assert.deepStrictEqual(succeededResultsFrom(result), [ 'a' ]);
    });

    test('succeededResultsFrom ignores configuration failures', function () {
        const configurationFailure: Result<readonly string[], ConfigurationError> = Result.err({
            type: 'configuration',
            issues: [ 'Invalid configuration' ]
        });

        assert.deepStrictEqual(succeededResultsFrom(configurationFailure), []);
    });

    test('partialFailureMessages returns each failure message', function () {
        assert.deepStrictEqual(
            partialFailureMessages({
                skipped: [ { packageName: 'later', reason: 'An earlier dependency generation failed' } ],
                succeeded: [ 'a' ],
                failures: [ new Error('first'), new Error('second') ]
            }),
            [ 'first', 'second' ]
        );
    });

    test('mapResolvePartialFailure keeps failures and resets succeeded items', function () {
        const failures = [ new Error('broken') ] as const;

        assert.deepStrictEqual(
            mapResolvePartialFailure<string>({
                type: 'partial',
                error: {
                    skipped: [ { packageName: 'later', reason: 'An earlier dependency generation failed' } ],
                    succeeded: [],
                    failures
                }
            }),
            {
                skipped: [ { packageName: 'later', reason: 'An earlier dependency generation failed' } ],
                type: 'partial',
                succeeded: [],
                failures
            }
        );
    });
});
