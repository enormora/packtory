import assert from 'node:assert';
import { stripVTControlCharacters } from 'node:util';
import { suite, test } from 'mocha';
import { dim } from 'yoctocolors';
import { noPublication, stagedForApproval } from '../../bundle-emitter/publication-outcome.ts';
import type { PublishFailure } from '../../packtory/packtory-results.ts';
import { versionedPublishBundleFixture } from '../../test-libraries/publish-stage-fixtures.ts';
import {
    publicationStateFixture,
    publishedReleaseArtifactsFixture,
    type PublicationFixtureOverrides
} from '../../test-libraries/published-release-artifact-fixtures.ts';
import { printDryRunNote, printPublishFailure, printSuccessSummary } from './failure-printing.ts';
import { getSuccessSymbol } from './runner-symbols.ts';

type PartialPublishFailure = Extract<PublishFailure, { readonly type: 'partial'; }>;
type BuildAndPublishResult = PartialPublishFailure['succeeded'][number];

type CapturedLogger = {
    readonly log: (message: string) => void;
    readonly messages: readonly string[];
};

function captureLogger(): CapturedLogger {
    const messages: string[] = [];
    return {
        log(message) {
            messages.push(message);
        },
        messages
    };
}

function publishResult(
    name: string,
    state: PublicationFixtureOverrides
): BuildAndPublishResult {
    const version = '1.0.0';
    return {
        bundle: versionedPublishBundleFixture(name, version),
        extraFiles: [],
        ...publicationStateFixture(state)
    };
}

function alreadyPublishedResult(name: string): BuildAndPublishResult {
    return publishResult(name, {
        status: 'already-published',
        previousReleaseArtifacts: publishedReleaseArtifactsFixture({ version: '1.0.0', gitHead: undefined, files: [] })
    });
}

suite('failure-printing', function () {
    suite('dry-run notes', function () {
        test('printDryRunNote does not log anything when noDryRun is true', function () {
            const sink = captureLogger();
            printDryRunNote(sink.log, { noDryRun: true });

            assert.deepStrictEqual(sink.messages, []);
        });

        test('printDryRunNote logs a single dry-run reminder when noDryRun is false', function () {
            const sink = captureLogger();
            printDryRunNote(sink.log, { noDryRun: false });

            assert.strictEqual(sink.messages.length, 1);
            assert.match(sink.messages[0] ?? '', /dry-run mode was enabled/u);
        });
    });

    suite('validation failures', function () {
        test('printPublishFailure formats config issues with bullet list when type is config', function () {
            const sink = captureLogger();
            const failure: PublishFailure = { type: 'configuration', issues: [ 'issue A', 'issue B' ] };

            printPublishFailure(sink.log, failure, false, false);

            assert.strictEqual(sink.messages.length, 1);
            const message = sink.messages[0] ?? '';
            assert.match(message, /The provided config is invalid, there are 2 issue\(s\)/u);
            assert.match(message, /- issue A\n- issue B/u);
        });

        test('printPublishFailure formats check issues with bullet list when type is checks', function () {
            const sink = captureLogger();
            const failure: PublishFailure = { type: 'checks', issues: [ 'check X' ] };

            printPublishFailure(sink.log, failure, false, false);

            const message = sink.messages[0] ?? '';
            assert.match(message, /Checks failed, there are 1 issue\(s\)/u);
            assert.match(message, /- check X/u);
        });
    });

    test('printPublishFailure summarises partial failures with recursive cause messages when type is partial', function () {
        const sink = captureLogger();
        const failure: PublishFailure = {
            skipped: [],
            type: 'partial',
            succeeded: [
                publishResult('package-a', { publication: stagedForApproval('stage-a') }),
                publishResult('package-b', { publication: noPublication })
            ],
            failures: [
                new Error('package-c failed', {
                    cause: new Error('registry failed', { cause: new Error('connection reset') })
                })
            ]
        };

        printPublishFailure(sink.log, failure, true, false);

        assert.ok((sink.messages[0] ?? '').includes('package(s) failed'));
        assert.ok((sink.messages[0] ?? '').includes('- package-c failed'));
        assert.ok((sink.messages[0] ?? '').includes('  Caused by: registry failed'));
        assert.ok((sink.messages[0] ?? '').includes('    Caused by: connection reset'));
        assert.deepStrictEqual(sink.messages[1], 'Staged packages:\n- package-a@1.0.0: stage-a');
    });

    test('printPublishFailure includes skipped packages in the total and reports their count', function () {
        const sink = captureLogger();
        const failure: PublishFailure = {
            type: 'partial',
            succeeded: [ publishResult('package-a', { publication: noPublication }) ],
            failures: [ new Error('package-b failed') ],
            skipped: [ { packageName: 'package-c', reason: 'An earlier dependency generation failed' } ]
        };

        printPublishFailure(sink.log, failure, false, false);

        assert.deepStrictEqual(sink.messages.map(stripVTControlCharacters), [
            '✖ 1 from 3 package(s) failed; 1 succeeded; 1 skipped\n- package-b failed'
        ]);
    });

    test('printPublishFailure appends stack traces for partial failures when trace is enabled', function () {
        const sink = captureLogger();
        const failure: PublishFailure = {
            skipped: [],
            type: 'partial',
            succeeded: [],
            failures: [
                new Error('package-c failed', {
                    cause: new Error('registry failed')
                })
            ]
        };

        printPublishFailure(sink.log, failure, false, true);

        const message = sink.messages[0] ?? '';
        assert.match(message, /- package-c failed\n {2}Caused by: registry failed/u);
        assert.match(message, /Stack trace: Error: package-c failed/u);
        assert.match(message, /Caused by stack trace: Error: registry failed/u);
    });

    test('printPublishFailure omits the staged package list when no partial successes were staged', function () {
        const sink = captureLogger();
        const failure: PublishFailure = {
            skipped: [],
            type: 'partial',
            succeeded: [ publishResult('package-a', { publication: noPublication }) ],
            failures: [ new Error('package-b failed') ]
        };

        printPublishFailure(sink.log, failure, true, false);

        assert.strictEqual(sink.messages.length, 1);
        assert.ok((sink.messages[0] ?? '').includes('- package-b failed'));
    });

    test('printSuccessSummary logs the count of published packages', function () {
        const sink = captureLogger();

        printSuccessSummary(sink.log, [
            publishResult('a', { publication: noPublication }),
            publishResult('b', { publication: noPublication })
        ], { stage: false });

        assert.strictEqual(sink.messages[0], `${getSuccessSymbol()} Success: all 2 package(s) have been published`);
    });

    test('printSuccessSummary logs stage ids for staged packages', function () {
        const sink = captureLogger();

        printSuccessSummary(
            sink.log,
            [
                publishResult('a', { publication: stagedForApproval('stage-a') }),
                alreadyPublishedResult('b')
            ],
            { stage: true }
        );

        assert.strictEqual(
            sink.messages[0],
            `${getSuccessSymbol()} Success: staged 1 package(s); ${dim('1')} already up-to-date`
        );
        assert.strictEqual(sink.messages[1], 'Staged packages:\n- a@1.0.0: stage-a');
    });

    test('printSuccessSummary omits the unchanged suffix when every successful package was staged', function () {
        const sink = captureLogger();

        printSuccessSummary(
            sink.log,
            [
                publishResult('a', { publication: stagedForApproval('stage-a') })
            ],
            { stage: true }
        );

        assert.strictEqual(sink.messages[0], `${getSuccessSymbol()} Success: staged 1 package(s)`);
        assert.strictEqual(sink.messages[1], 'Staged packages:\n- a@1.0.0: stage-a');
    });

    test('printSuccessSummary reports when stage mode found nothing to stage', function () {
        const sink = captureLogger();

        printSuccessSummary(
            sink.log,
            [
                alreadyPublishedResult('a')
            ],
            { stage: true }
        );

        assert.strictEqual(
            sink.messages[0],
            `${getSuccessSymbol()} Success: no packages were staged; all 1 package(s) were already up-to-date`
        );
        assert.strictEqual(sink.messages.length, 1);
    });
});
