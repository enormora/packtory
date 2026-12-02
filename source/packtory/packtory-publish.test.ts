import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import {
    unusedScheduler,
    failingScheduler,
    stubPackageProcessor,
    stubProgressBroadcaster
} from '../test-libraries/orchestrator-stub-fixtures.ts';
import {
    publishableConfigurationFixture,
    resolvedPublishScheduleFixture
} from '../test-libraries/publish-stage-fixtures.ts';
import type { PublishStageDependencies } from './stages/publish-stage.ts';
import { createRunBuildAndPublishValidated } from './packtory-publish.ts';

function happyDependencies(): PublishStageDependencies {
    return {
        packageProcessor: stubPackageProcessor,
        scheduler: unusedScheduler,
        progressBroadcaster: stubProgressBroadcaster,
        repositoryFolder: '/'
    };
}

suite('packtory-publish', function () {
    test('createRunBuildAndPublishValidated maps resolve failures into publish failures via the mapping helper', async function () {
        const run = createRunBuildAndPublishValidated(happyDependencies());

        const result = await run(
            publishableConfigurationFixture('package-a'),
            { dryRun: false, stage: false },
            async function () {
                return Result.err({ type: 'configuration', issues: [ 'bad' ] });
            }
        );

        if (!result.isErr) {
            assert.fail('expected the result to be an error');
        }
        assert.deepStrictEqual(result.error, { type: 'configuration', issues: [ 'bad' ] });
    });

    test('createRunBuildAndPublishValidated wraps publish-stage partial failures into the publish-partial variant', async function () {
        const dependencies = {
            ...happyDependencies(),
            scheduler: failingScheduler({ skipped: [], succeeded: [], failures: [ new Error('boom') ] })
        };

        const run = createRunBuildAndPublishValidated(dependencies);

        const result = await run(
            publishableConfigurationFixture('package-a'),
            { dryRun: false, stage: false },
            async function (configuration) {
                return Result.ok(await resolvedPublishScheduleFixture(configuration));
            }
        );

        if (!result.isErr) {
            assert.fail('expected the result to be an error');
        }
        assert.strictEqual(result.error.type, 'partial');
    });
});
