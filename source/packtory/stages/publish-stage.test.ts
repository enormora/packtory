import assert from 'node:assert';
import { suite, test } from 'mocha';
import { noPublication } from '../../bundle-emitter/publication-outcome.ts';
import { createProgressBroadcaster } from '../../progress/progress-broadcaster.ts';
import {
    captureSchedulerCalls,
    createIteratingScheduler as iteratingScheduler
} from '../../test-libraries/iterating-scheduler.ts';
import {
    failingDependencies,
    stubPackageProcessor,
    stubProgressBroadcaster
} from '../../test-libraries/orchestrator-stub-fixtures.ts';
import {
    buildAndPublishResultFixture,
    publishableConfigurationFixture,
    resolvedPublishScheduleFixture,
    versionedPublishBundleFixture
} from '../../test-libraries/publish-stage-fixtures.ts';
import type { PackageProcessor } from '../package-processing/package-processor.ts';
import { determineVersionAndPublishAll } from './publish-stage.ts';

suite('publish-stage', function () {
    test('determineVersionAndPublishAll forwards a scheduler failure unchanged', async function () {
        const configuration = publishableConfigurationFixture('package-a');
        const result = await determineVersionAndPublishAll(
            failingDependencies('boom'),
            await resolvedPublishScheduleFixture(configuration),
            { dryRun: false, stage: false }
        );

        assert.strictEqual(result.isErr, true);
    });

    test('determineVersionAndPublishAll exposes dry-run bundles via selectNext and progress events', async function () {
        const bundle = versionedPublishBundleFixture('package-a', '2.0.0');
        const published = buildAndPublishResultFixture(bundle);
        const processor: PackageProcessor = {
            ...stubPackageProcessor,
            async tryBuildAndPublish() {
                return published;
            }
        };
        const capture = captureSchedulerCalls();
        const configuration = publishableConfigurationFixture('package-a');

        await determineVersionAndPublishAll(
            {
                packageProcessor: processor,
                scheduler: iteratingScheduler([ 'package-a' ], capture),
                progressBroadcaster: stubProgressBroadcaster,
                repositoryFolder: '/'
            },
            await resolvedPublishScheduleFixture(configuration),
            { dryRun: true, stage: false }
        );

        assert.partialDeepStrictEqual(capture, {
            selected: [ bundle ],
            events: [
                { version: '2.0.0', status: 'new-version', publication: noPublication }
            ],
            emitScheduledEvents: false
        });
    });

    test('determineVersionAndPublishAll emits publish package failures to subscribers', async function () {
        const broadcaster = createProgressBroadcaster();
        const failures: unknown[] = [];
        broadcaster.consumer.on('packageFailed', function (payload) {
            failures.push(payload);
        });
        const configuration = publishableConfigurationFixture('package-a');
        const processor: PackageProcessor = {
            ...stubPackageProcessor,
            async tryBuildAndPublish() {
                throw new Error('publish failed');
            }
        };

        await determineVersionAndPublishAll(
            {
                packageProcessor: processor,
                scheduler: iteratingScheduler([ 'package-a' ]),
                progressBroadcaster: broadcaster,
                repositoryFolder: '/'
            },
            await resolvedPublishScheduleFixture(configuration),
            { dryRun: false, stage: false }
        );

        assert.deepStrictEqual(failures, [
            { packageName: 'package-a', stage: 'publish', message: 'publish failed' }
        ]);
    });
});
