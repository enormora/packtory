import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { Result } from 'true-myth';
import { assertDeepSubset } from '../../test-libraries/deep-subset-assertion.ts';
import {
    createProgressBroadcaster,
    type Events,
    type ProgressBroadcaster
} from '../../progress/progress-broadcaster.ts';
import { toOutcome } from '../../test-libraries/result-helpers.ts';
import {
    createRunner,
    noPublicationOutcome,
    type Overrides
} from '../../test-libraries/runner-test-support.ts';

suite('runner publish feedback', function () {
    async function expectRunnerToReportFailure(overrides: Overrides, expectedMessage: string): Promise<void> {
        const log = fake();
        const runner = createRunner({ ...overrides, log });

        const exitCode = await runner.run([ 'foo', 'bar', 'publish', '--no-dry-run' ]);

        assert.strictEqual(exitCode, 1);
        assert.strictEqual(log.firstCall.args[0], expectedMessage);
    }

    suite('throwing and issue output', function () {
        test('reports the error when buildAndPublishAll() throws', async function () {
            const log = fake();
            const runner = createRunner({ buildAndPublishAll: fake.rejects(new Error('foo')), log });

            const exitCode = await runner.run([ 'foo', 'bar', 'publish', '--no-dry-run' ]);

            assert.strictEqual(exitCode, 1);
            assert.strictEqual(log.firstCall.args[0], 'foo');
        });

        async function runWithIssues(
            type: 'checks' | 'configuration',
            issues: readonly [string, ...(readonly string[])]
        ): Promise<{ readonly log: SinonSpy; }> {
            const buildAndPublishAll = fake.resolves(toOutcome(Result.err({ type, issues })));
            const log = fake();
            const runner = createRunner({ buildAndPublishAll, log });

            await runner.run([ 'foo', 'bar', 'publish' ]);
            return { log };
        }

        test('prints error summary when publish command encounters config errors', async function () {
            const { log } = await runWithIssues('configuration', [ 'foo' ]);
            assertDeepSubset(log, {
                callCount: 2,
                firstCall: {
                    arguments: [
                        '✖ The provided config is invalid, there are 1 issue(s)\n\n- foo'
                    ]
                }
            });
        });

        test('prints every config issue on its own bullet line', async function () {
            const { log } = await runWithIssues('configuration', [ 'foo', 'bar' ]);
            assert.deepStrictEqual(log.firstCall.args, [
                '✖ The provided config is invalid, there are 2 issue(s)\n\n- foo\n- bar'
            ]);
        });

        test('prints error summary when publish command encounters check errors', async function () {
            const { log } = await runWithIssues('checks', [ 'foo' ]);
            assertDeepSubset(log, {
                callCount: 2,
                firstCall: {
                    arguments: [ '✖ Checks failed, there are 1 issue(s)\n\n- foo' ]
                }
            });
        });

        test('prints every check issue on its own bullet line', async function () {
            const { log } = await runWithIssues('checks', [ 'foo', 'bar' ]);
            assert.deepStrictEqual(log.firstCall.args, [ '✖ Checks failed, there are 2 issue(s)\n\n- foo\n- bar' ]);
        });
    });

    suite('publish summaries', function () {
        const dryRunNote =
            '⚠  Note: dry-run mode was enabled, so there was nothing really published; add the --no-dry-run flag to disable dry-run mode';

        async function runPublishCapturingLog(
            buildAndPublishAll: SinonSpy,
            extraArguments: readonly string[] = []
        ): Promise<SinonSpy> {
            const log = fake();
            const runner = createRunner({ buildAndPublishAll, log });
            await runner.run([ 'foo', 'bar', 'publish', ...extraArguments ]);
            return log;
        }

        const partialResultWithTwoFailures = toOutcome(
            Result.err({
                skipped: [],
                type: 'partial' as const,
                succeeded: [ 'foo' ],
                failures: [ new Error('first'), new Error('second') ]
            })
        );

        test('prints error summary and dry-run note when publish command encounters partial errors', async function () {
            const log = await runPublishCapturingLog(fake.resolves(partialResultWithTwoFailures));

            assertDeepSubset(log, {
                callCount: 2,
                firstCall: {
                    arguments: [
                        '✖ 2 from 3 package(s) failed; 1 succeeded; 0 skipped\n- first\n- second'
                    ]
                },
                secondCall: {
                    arguments: [ dryRunNote ]
                }
            });
        });

        test('prints error summary without dry-run note when publish command encounters partial errors and dry-run mode is disabled', async function () {
            const log = await runPublishCapturingLog(fake.resolves(partialResultWithTwoFailures), [ '--no-dry-run' ]);

            assertDeepSubset(log, {
                callCount: 1,
                firstCall: {
                    arguments: [
                        '✖ 2 from 3 package(s) failed; 1 succeeded; 0 skipped\n- first\n- second'
                    ]
                }
            });
        });

        test('prints success summary and dry-run note when publish command had no errors', async function () {
            const log = await runPublishCapturingLog(fake.resolves(toOutcome(Result.ok([ 'foo', 'bar' ]))));

            assertDeepSubset(log, {
                callCount: 2,
                firstCall: {
                    arguments: [ '✔ Success: all 2 package(s) have been published' ]
                },
                secondCall: {
                    arguments: [ dryRunNote ]
                }
            });
        });

        test('prints success summary without dry-run note when publish command had no errors and dry-run mode is disabled', async function () {
            const log = await runPublishCapturingLog(fake.resolves(toOutcome(Result.ok([ 'foo', 'bar' ]))), [
                '--no-dry-run'
            ]);

            assertDeepSubset(log, {
                callCount: 1,
                firstCall: {
                    arguments: [ '✔ Success: all 2 package(s) have been published' ]
                }
            });
        });
    });

    suite('spinners and progress', function () {
        test('stops all spinners when buildAndPublishAll throws', async function () {
            const stopAll = fake();
            await expectRunnerToReportFailure({
                buildAndPublishAll: fake.rejects(new Error('foo')),
                spinnerRenderer: { stopAll }
            }, 'foo');
            assert.strictEqual(stopAll.callCount, 1);
        });

        test('stops all spinners when buildAndPublishAll finishes without errors', async function () {
            const stopAll = fake();
            const buildAndPublishAll = fake.resolves(toOutcome(Result.ok([])));
            const runner = createRunner({ buildAndPublishAll, spinnerRenderer: { stopAll } });

            await runner.run([ 'foo', 'bar', 'publish' ]);
            assert.strictEqual(stopAll.callCount, 1);
        });

        test('adds a spinner when progressBroadcaster receives a "scheduled" event', async function () {
            const add = fake();
            const buildAndPublishAll = fake.resolves(toOutcome(Result.ok([])));
            const progressBroadcaster = createProgressBroadcaster();
            const runner = createRunner({ buildAndPublishAll, spinnerRenderer: { add }, progressBroadcaster });

            await runner.run([ 'foo', 'bar', 'publish' ]);
            progressBroadcaster.provider.emit('scheduled', { packageName: 'foo' });

            assertDeepSubset(add, {
                callCount: 1,
                firstCall: {
                    arguments: [ 'foo', 'foo', 'Scheduled …' ]
                }
            });
        });

        async function runWithProgressEvent<TEventName extends keyof Events>(
            spinnerRenderer: NonNullable<Overrides['spinnerRenderer']>,
            eventName: TEventName,
            eventPayload: Events[TEventName]
        ): Promise<ProgressBroadcaster> {
            const buildAndPublishAll = fake.resolves(toOutcome(Result.ok([])));
            const progressBroadcaster = createProgressBroadcaster();
            const runner = createRunner({ buildAndPublishAll, spinnerRenderer, progressBroadcaster });

            await runner.run([ 'foo', 'bar', 'publish' ]);
            progressBroadcaster.provider.emit(eventName, eventPayload);
            return progressBroadcaster;
        }

        test('stops a running spinner with failure status when progressBroadcaster receives an "error" event', async function () {
            const stop = fake();
            await runWithProgressEvent({ stop }, 'error', { packageName: 'foo', error: new Error('bar') });

            assertDeepSubset(stop, {
                callCount: 1,
                firstCall: {
                    arguments: [ 'foo', 'failure', 'bar' ]
                }
            });
        });

        test('stops a running spinner with success status when progressBroadcaster receives an "done" event and already-published status', async function () {
            const stop = fake();
            await runWithProgressEvent({ stop }, 'done', {
                packageName: 'foo',
                version: '1',
                status: 'already-published',
                publication: noPublicationOutcome
            });

            assertDeepSubset(stop, {
                callCount: 1,
                firstCall: {
                    arguments: [
                        'foo',
                        'success',
                        'Nothing has changed, published version 1 is already up-to-date'
                    ]
                }
            });
        });

        test('stops a running spinner with success status when progressBroadcaster receives an "done" event and initial-version status', async function () {
            const stop = fake();
            await runWithProgressEvent({ stop }, 'done', {
                packageName: 'foo',
                version: '1',
                status: 'initial-version',
                publication: noPublicationOutcome
            });

            assertDeepSubset(stop, {
                callCount: 1,
                firstCall: {
                    arguments: [ 'foo', 'success', 'First version 1 has been published' ]
                }
            });
        });

        test('stops a running spinner with success status when progressBroadcaster receives an "done" event and new-version status', async function () {
            const stop = fake();
            await runWithProgressEvent({ stop }, 'done', {
                packageName: 'foo',
                version: '1',
                status: 'new-version',
                publication: noPublicationOutcome
            });

            assertDeepSubset(stop, {
                callCount: 1,
                firstCall: {
                    arguments: [ 'foo', 'success', 'New version 1 published' ]
                }
            });
        });

        test('updates a running spinner message when a "building" event is received', async function () {
            const updateMessage = fake();
            await runWithProgressEvent({ updateMessage }, 'building', { packageName: 'foo', version: '1' });

            assertDeepSubset(updateMessage, {
                callCount: 1,
                firstCall: {
                    arguments: [ 'foo', 'Building package with version 1' ]
                }
            });
        });

        test('updates a running spinner message when a "rebuilding" event is received', async function () {
            const updateMessage = fake();
            await runWithProgressEvent({ updateMessage }, 'rebuilding', { packageName: 'foo', version: '1' });

            assertDeepSubset(updateMessage, {
                callCount: 1,
                firstCall: {
                    arguments: [ 'foo', 'Rebuilding package with version 1' ]
                }
            });
        });
    });
});
