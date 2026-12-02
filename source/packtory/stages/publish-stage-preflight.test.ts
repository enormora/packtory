import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { createProgressBroadcaster } from '../../progress/progress-broadcaster.ts';
import {
    captureSchedulerCalls,
    createIteratingScheduler as iteratingScheduler
} from '../../test-libraries/iterating-scheduler.ts';
import {
    stubPackageProcessor,
    stubProgressBroadcaster
} from '../../test-libraries/orchestrator-stub-fixtures.ts';
import {
    buildAndPublishResultFixture,
    configurationWithPackageChangelog,
    publishableConfigurationFixture,
    publishableConfigurationFixtures,
    resolvedPublishScheduleFixture,
    versionedPublishBundleFixture
} from '../../test-libraries/publish-stage-fixtures.ts';
import type { PreparedBuildResult } from '../package-publication.ts';
import { createScheduler } from '../scheduler.ts';
import { determineVersionAndPublishAll } from './publish-stage.ts';

type PackageProcessor = typeof stubPackageProcessor;
type ProcessorScenario = {
    readonly bundle: PreparedBuildResult['bundle'];
    readonly prepared: PreparedBuildResult;
    readonly processor: PackageProcessor;
    readonly publishPreparedPackage: ReturnType<typeof fake.resolves>;
};

function createSuccessfulPreflightProcessor(): ProcessorScenario & {
    readonly tryBuildAndPublish: ReturnType<typeof fake.resolves>;
} {
    const bundle = versionedPublishBundleFixture('package-a', '2.0.0');
    const prepared = buildAndPublishResultFixture(bundle);
    const tryBuildAndPublish = fake.resolves(prepared);
    const publishPreparedPackage = fake.resolves({ ...prepared, publication: { type: 'published' } });
    return {
        bundle,
        prepared,
        processor: {
            ...stubPackageProcessor,
            tryBuildAndPublish,
            publishPreparedPackage
        },
        publishPreparedPackage,
        tryBuildAndPublish
    };
}

function createFailingPreflightProcessor(): ProcessorScenario {
    const bundle = versionedPublishBundleFixture('package-a', '2.0.0');
    let preflightAttempt = 0;
    const prepared = buildAndPublishResultFixture(bundle);
    const publishPreparedPackage = fake.resolves({ ...prepared, publication: { type: 'published' } });
    return {
        bundle,
        prepared,
        processor: {
            ...stubPackageProcessor,
            async tryBuildAndPublish() {
                preflightAttempt += 1;
                if (preflightAttempt === 2) {
                    throw new Error('target version collision');
                }
                return buildAndPublishResultFixture(bundle);
            },
            publishPreparedPackage
        },
        publishPreparedPackage
    };
}

suite('publish-stage preflight', function () {
    test('publishes every prepared package from the same dependency generation', async function () {
        const broadcaster = createProgressBroadcaster();
        const configuration = publishableConfigurationFixtures([ 'package-a', 'package-b' ]);
        const published: string[] = [];
        const processor: PackageProcessor = {
            ...stubPackageProcessor,
            async tryBuildAndPublish(options) {
                return buildAndPublishResultFixture(versionedPublishBundleFixture(options.buildOptions.name, '2.0.0'));
            },
            async publishPreparedPackage(options, prepared) {
                assert.strictEqual(options.buildOptions.name, prepared.bundle.name);
                published.push(prepared.bundle.name);
                return prepared.status === 'already-published'
                    ? prepared
                    : { ...prepared, publication: { type: 'published' } };
            }
        };
        const result = await determineVersionAndPublishAll(
            {
                packageProcessor: processor,
                scheduler: createScheduler({ progressBroadcastProvider: broadcaster.provider }),
                progressBroadcaster: broadcaster,
                repositoryFolder: '/'
            },
            await resolvedPublishScheduleFixture(configuration),
            { dryRun: false, stage: false }
        );

        assert.ok(result.isOk);
        assert.deepStrictEqual(published, [ 'package-a', 'package-b' ]);
    });

    test('determineVersionAndPublishAll publishes prepared results after successful preflight', async function () {
        const { bundle, prepared, processor, publishPreparedPackage, tryBuildAndPublish } =
            createSuccessfulPreflightProcessor();
        const capture = captureSchedulerCalls();
        const configuration = configurationWithPackageChangelog();

        const result = await determineVersionAndPublishAll(
            {
                packageProcessor: processor,
                scheduler: iteratingScheduler([ 'package-a' ], capture),
                progressBroadcaster: stubProgressBroadcaster,
                repositoryFolder: '/'
            },
            await resolvedPublishScheduleFixture(configuration),
            { dryRun: false, stage: false }
        );

        assert.strictEqual(result.isOk, true);
        assert.strictEqual(publishPreparedPackage.callCount, 1);
        assert.strictEqual(publishPreparedPackage.firstCall.args[1], prepared);
        assert.strictEqual(publishPreparedPackage.firstCall.args[0], tryBuildAndPublish.firstCall.args[0]);
        assert.partialDeepStrictEqual(tryBuildAndPublish.firstCall.args[0], {
            buildOptions: { ignoredAttributionPaths: [ 'source/CHANGELOG.md' ] }
        });
        assert.partialDeepStrictEqual(capture, {
            selected: [ bundle ],
            events: [
                { version: '2.0.0', status: 'new-version', publication: { type: 'published' } }
            ],
            emitScheduledEvents: false
        });
    });

    test('determineVersionAndPublishAll does not publish any package when preflight fails', async function () {
        const { processor, publishPreparedPackage } = createFailingPreflightProcessor();
        const configurationWithTwoPackages = publishableConfigurationFixtures([ 'package-a', 'package-b' ]);

        const result = await determineVersionAndPublishAll(
            {
                packageProcessor: processor,
                scheduler: iteratingScheduler([ 'package-a', 'package-b' ]),
                progressBroadcaster: stubProgressBroadcaster,
                repositoryFolder: '/'
            },
            await resolvedPublishScheduleFixture(configurationWithTwoPackages),
            { dryRun: false, stage: false }
        );

        if (!result.isErr) {
            assert.fail('expected preflight failure');
        }
        assert.strictEqual(publishPreparedPackage.callCount, 0);
        assert.deepStrictEqual(result.error.succeeded, []);
        assert.strictEqual(result.error.failures[0].message, 'target version collision');
    });

    test('determineVersionAndPublishAll emits prepared publish failures to subscribers', async function () {
        const { prepared, processor } = createSuccessfulPreflightProcessor();
        const broadcaster = createProgressBroadcaster();
        const failures: unknown[] = [];
        broadcaster.consumer.on('packageFailed', function (payload) {
            failures.push(payload);
        });
        const failingProcessor: PackageProcessor = {
            ...processor,
            publishPreparedPackage: fake.rejects(new Error('prepared publish failed'))
        };

        const configuration = publishableConfigurationFixture('package-a');
        await determineVersionAndPublishAll(
            {
                packageProcessor: failingProcessor,
                scheduler: iteratingScheduler([ 'package-a' ]),
                progressBroadcaster: broadcaster,
                repositoryFolder: '/'
            },
            await resolvedPublishScheduleFixture(configuration),
            { dryRun: false, stage: false }
        );

        assert.strictEqual(prepared.bundle.name, 'package-a');
        assert.deepStrictEqual(failures, [
            { packageName: 'package-a', stage: 'publish', message: 'prepared publish failed' }
        ]);
    });
});
