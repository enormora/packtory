/* eslint-disable import/max-dependencies -- orchestrator integration tests cast partial mocks of complex orchestrator types */
import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import { publishedReleaseArtifactsFixture } from '../test-libraries/published-release-artifact-fixtures.ts';
import type { ArtifactsBuilder } from '../artifacts/artifacts-builder.ts';
import {
    buildAndPublishResultFixture,
    publishableConfigurationFixtures,
    resolvedPublishScheduleFixture,
    versionedPublishBundleFixture
} from '../test-libraries/publish-stage-fixtures.ts';
import { createIteratingScheduler } from '../test-libraries/iterating-scheduler.ts';
import { stubPackageProcessor, stubProgressBroadcaster } from '../test-libraries/orchestrator-stub-fixtures.ts';
import { versionedBundleWithManifest } from '../test-libraries/bundle-fixtures.ts';
import type { PreparedBuildResult } from './package-publication.ts';
import {
    createDiffAgainstLatestPublishedValidated,
    type ReleaseDiffOrchestratorDependencies
} from './packtory-release-diff.ts';
import type { ReleaseDiffAllResult } from './packtory-results.ts';
import { createScheduler, type Scheduler as PackageScheduler } from './scheduler.ts';

const emptyArtifacts: Pick<ArtifactsBuilder, 'collectContents'> = {
    collectContents() {
        return [];
    }
};

type DerivedTransitionSpecification = {
    readonly buildResult: PreparedBuildResult;
    readonly expectedState: 'changed' | 'first-publish' | 'unchanged';
    readonly expectedVersionTransition: string;
    readonly expectedPreviousVersionLabel: string;
};

function createDiff(
    scheduler: PackageScheduler,
    packageProcessor: ReleaseDiffOrchestratorDependencies['packageProcessor'] = stubPackageProcessor,
    artifactsBuilder = emptyArtifacts
): ReturnType<typeof createDiffAgainstLatestPublishedValidated> {
    const dependencies: ReleaseDiffOrchestratorDependencies = {
        artifactsBuilder,
        packageProcessor,
        progressBroadcaster: stubProgressBroadcaster,
        scheduler,
        repositoryFolder: '/'
    };
    return createDiffAgainstLatestPublishedValidated(dependencies);
}

const resolveConfiguredPackages: Parameters<ReturnType<typeof createDiff>>[1] = async function (configuration) {
    return Result.ok(await resolvedPublishScheduleFixture(configuration));
};

async function assertDerivedTransition(input: DerivedTransitionSpecification): Promise<void> {
    const scheduler = createScheduler({ progressBroadcastProvider: stubProgressBroadcaster.provider });
    const diff = createDiff(scheduler, {
        ...stubPackageProcessor,
        async tryBuildAndPublish() {
            return input.buildResult;
        }
    });
    const result = await diff(publishableConfigurationFixtures([ 'package-a' ]), resolveConfiguredPackages);

    if (result.isErr) {
        assert.fail(`expected Ok, got ${result.error.type}`);
    }
    const [ entry ] = result.value;
    if (entry === undefined) {
        assert.fail('expected a release diff entry');
    }
    assert.partialDeepStrictEqual(entry, {
        state: input.expectedState,
        versionTransition: input.expectedVersionTransition,
        previousVersionLabel: input.expectedPreviousVersionLabel
    });
}

type ReleaseDiffError = Extract<ReleaseDiffAllResult, { readonly isErr: true; }>['error'];

function expectPartialError(result: ReleaseDiffAllResult): Extract<ReleaseDiffError, { readonly type: 'partial'; }> {
    if (result.isOk) {
        assert.fail('expected Err');
    }
    if (result.error.type !== 'partial') {
        assert.fail(`expected partial, got ${result.error.type}`);
    }
    return result.error;
}

suite('packtory-release-diff', function () {
    test('runs dry-run publish preparation with staged publishing disabled', async function () {
        let sawDryRunStageFlag = false;
        const diff = createDiff(createIteratingScheduler([ 'package-a' ]), {
            ...stubPackageProcessor,
            async tryBuildAndPublish(options) {
                sawDryRunStageFlag = true;
                assert.strictEqual(options.stage, false);
                return {
                    status: 'already-published',
                    bundle: versionedBundleWithManifest({
                        name: 'package-a',
                        version: '1.0.0',
                        packageManifest: { name: 'package-a', version: '1.0.0' }
                    }),
                    extraFiles: [],
                    publication: { type: 'none' },
                    previousReleaseArtifacts: publishedReleaseArtifactsFixture({
                        version: '1.0.0',
                        gitHead: undefined,
                        files: []
                    })
                };
            }
        });

        const result = await diff(publishableConfigurationFixtures([ 'package-a' ]), resolveConfiguredPackages);

        assert.strictEqual(result.isOk, true);
        assert.strictEqual(sawDryRunStageFlag, true);
    });

    test('returns a config Err when resolve-and-link returns a non-partial failure (unchanged passthrough)', async function () {
        const diff = createDiff(createIteratingScheduler([]));

        const result = await diff(publishableConfigurationFixtures([ 'package-a' ]), async function () {
            return Result.err({ type: 'configuration', issues: [ 'bad' ] });
        });

        if (result.isOk) {
            assert.fail('expected Err');
        }
        assert.strictEqual(result.error.type, 'configuration');
    });

    test('returns a partial Err with empty succeeded and the resolve-stage failures when resolve-and-link returns a partial failure', async function () {
        const diff = createDiff(createIteratingScheduler([]));
        const resolveFailures = [ new Error('resolve a'), new Error('resolve b') ] as const;

        const result = await diff(publishableConfigurationFixtures([ 'package-a' ]), async function () {
            return Result.err({ type: 'partial', error: { skipped: [], succeeded: [], failures: resolveFailures } });
        });

        const partial = expectPartialError(result);
        assert.partialDeepStrictEqual(partial, {
            skipped: [],
            succeeded: [],
            failures: resolveFailures
        });
    });

    test('returns the preparation failure when no packages reach release diffing', async function () {
        const publishError = new Error('publish failed');
        const diff = createDiff({
            ...createScheduler({ progressBroadcastProvider: stubProgressBroadcaster.provider }),
            runIndependentSchedule() {
                assert.fail('No packages should reach the diff scheduler');
            }
        }, {
            ...stubPackageProcessor,
            async tryBuildAndPublish() {
                throw publishError;
            }
        });

        const result = await diff(publishableConfigurationFixtures([ 'package-a' ]), resolveConfiguredPackages);
        const { failures, succeeded } = expectPartialError(result);
        assert.deepStrictEqual(failures, [ publishError ]);
        assert.deepStrictEqual(succeeded, []);
    });

    test('keeps successful diffs from a generation with both preparation and diff failures', async function () {
        const publishError = new Error('publish failed');
        const stageError = new Error('stage failed');
        const diff = createDiff(
            createScheduler({ progressBroadcastProvider: stubProgressBroadcaster.provider }),
            {
                ...stubPackageProcessor,
                async tryBuildAndPublish({ buildOptions }) {
                    if (buildOptions.name === 'failed-preparation') {
                        throw publishError;
                    }
                    return buildAndPublishResultFixture(versionedPublishBundleFixture(buildOptions.name, '1.0.1'));
                }
            },
            {
                collectContents(bundle) {
                    if (bundle.name === 'failed-diff') {
                        throw stageError;
                    }
                    return [];
                }
            }
        );
        const configuration = publishableConfigurationFixtures([ 'failed-preparation', 'failed-diff', 'survivor' ]);

        const partial = expectPartialError(await diff(configuration, resolveConfiguredPackages));
        assert.deepStrictEqual(partial.failures, [ publishError ]);
        assert.deepStrictEqual(
            partial.succeeded.map(function (result) {
                return result.name;
            }),
            [ 'survivor' ]
        );
    });

    test('returns the release-diff failure after successful preparation', async function () {
        const stageError = new Error('stage failed');
        const diff = createDiff(
            createScheduler({ progressBroadcastProvider: stubProgressBroadcaster.provider }),
            {
                ...stubPackageProcessor,
                async tryBuildAndPublish() {
                    return buildAndPublishResultFixture(versionedPublishBundleFixture('package-a', '1.0.1'));
                }
            },
            {
                collectContents() {
                    throw stageError;
                }
            }
        );

        const result = await diff(publishableConfigurationFixtures([ 'package-a' ]), resolveConfiguredPackages);
        assert.deepStrictEqual(expectPartialError(result).failures, [ stageError ]);
    });

    test('derives a first-publish entry with versionTransition "(unpublished) -> X.Y.Z" from the build result when previousReleaseArtifacts is Nothing', async function () {
        await assertDerivedTransition({
            buildResult: {
                ...buildAndPublishResultFixture(versionedPublishBundleFixture('package-a', '1.0.0')),
                status: 'initial-version'
            },
            expectedState: 'first-publish',
            expectedVersionTransition: '(unpublished) -> 1.0.0',
            expectedPreviousVersionLabel: '(unpublished)'
        });
    });

    test('derives a changed entry with versionTransition "PREV -> NEW" from the build result when previousReleaseArtifacts carries a previous version', async function () {
        await assertDerivedTransition({
            buildResult: {
                ...buildAndPublishResultFixture(versionedPublishBundleFixture('package-a', '1.0.1')),
                previousReleaseArtifacts: publishedReleaseArtifactsFixture({
                    version: '1.0.0',
                    gitHead: undefined,
                    files: []
                })
            },
            expectedState: 'changed',
            expectedVersionTransition: '1.0.0 -> 1.0.1',
            expectedPreviousVersionLabel: '1.0.0'
        });
    });
});
