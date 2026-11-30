import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import { createBuildResultFixture } from '../test-libraries/preview-fixtures.ts';
import { configurationError } from './operation-failures.ts';
import {
    createPublishAllOutcome,
    createReleaseAnalysisOutcome,
    createReleasePlanOutcome,
    createResolveAndLinkAllOutcome,
    publishPartialFailure,
    resolvePartialFailure,
    type BuildReport
} from './packtory-results.ts';

function createFailureStub(): readonly [Error, ...Error[]] {
    return [ new Error('boom') ];
}

function buildReport(): BuildReport {
    return {
        schemaVersion: 1,
        generatedAt: 'x',
        packages: {},
        aggregate: { crossBundleLinks: [] }
    };
}

suite('packtory-results', function () {
    test('configurationError wraps the given issues in a discriminated config-failure variant', function () {
        assert.deepStrictEqual(configurationError([ 'a', 'b' ]), { type: 'configuration', issues: [ 'a', 'b' ] });
    });

    test('publishPartialFailure includes completed packages with their declared roots', function () {
        const completed = createBuildResultFixture({ packageName: 'completed' });
        const failure = publishPartialFailure({ skipped: [], succeeded: [ completed ], failures: createFailureStub() });
        assert.partialDeepStrictEqual(failure, { type: 'partial', failures: createFailureStub() });
        const [ succeeded ] = failure.succeeded;
        assert.strictEqual(succeeded?.bundle.name, 'completed');
        assert.strictEqual(Object.hasOwn(succeeded.bundle, 'rootLayout'), false);
        assert.deepStrictEqual(succeeded.bundle.roots, completed.bundle.rootLayout.roots);
    });

    test('resolvePartialFailure wraps a PartialError under the partial discriminator', function () {
        const partial = resolvePartialFailure({ skipped: [], succeeded: [], failures: createFailureStub() });
        assert.partialDeepStrictEqual(partial, {
            type: 'partial',
            error: { skipped: [], succeeded: [], failures: createFailureStub() }
        });
    });

    test('createPublishAllOutcome captures the result and the report getter', function () {
        const result = Result.err(configurationError([ 'Invalid configuration' ]));
        const report = buildReport();
        const outcome = createPublishAllOutcome(result, function () {
            return report;
        });

        assert.strictEqual(outcome.result, result);
        assert.strictEqual(outcome.getReport(), report);
    });

    test('createResolveAndLinkAllOutcome captures the result and the report getter', function () {
        const result = Result.err(configurationError([ 'Invalid configuration' ]));
        const outcome = createResolveAndLinkAllOutcome(result, function () {
            return undefined;
        });

        assert.strictEqual(outcome.result, result);
        assert.strictEqual(outcome.getReport(), undefined);
    });

    test('createReleaseAnalysisOutcome captures the result and the report getter', function () {
        const result = Result.err(configurationError([ 'Invalid configuration' ]));
        const report = buildReport();
        const outcome = createReleaseAnalysisOutcome(result, function () {
            return report;
        });

        assert.strictEqual(outcome.result, result);
        assert.strictEqual(outcome.getReport(), report);
    });

    test('createReleasePlanOutcome captures the result and the report getter', function () {
        const result = Result.err(configurationError([ 'Invalid configuration' ]));
        const report = buildReport();
        const outcome = createReleasePlanOutcome(result, function () {
            return report;
        });

        assert.strictEqual(outcome.result, result);
        assert.strictEqual(outcome.getReport(), report);
    });
});
