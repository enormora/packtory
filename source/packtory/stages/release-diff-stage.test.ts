import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import { assertDeepSubset } from '../../test-libraries/deep-subset-assertion.ts';
import { createIteratingScheduler } from '../../test-libraries/iterating-scheduler.ts';
import {
    buildAndPublishResultFixture,
    prepareReleasePackageFixture,
    versionedPublishBundleFixture
} from '../../test-libraries/publish-stage-fixtures.ts';
import { runReleaseDiffStage } from './release-diff-stage.ts';

suite('release-diff-stage', function () {
    test('returns artifact changes for the prepared packages', async function () {
        const packageName = 'package-a';
        const bundle = versionedPublishBundleFixture(packageName, '1.0.0');
        const prepared = prepareReleasePackageFixture(buildAndPublishResultFixture(bundle));

        const result = await runReleaseDiffStage({
            artifactsBuilder: {
                collectContents() {
                    return [ { filePath: 'index.js', content: 'export {};', isExecutable: false } ];
                }
            },
            scheduler: createIteratingScheduler([ packageName ])
        }, [ [ prepared ] ]);

        if (result.isErr) {
            assert.fail('expected a successful diff');
        }
        const changes = result.value.map(function (entry) {
            return { name: entry.name, added: entry.files.added };
        });
        assert.deepStrictEqual(changes, [ {
            name: packageName,
            added: [ { path: 'index.js', sizeBytes: 10, isExecutable: false } ]
        } ]);
    });

    test('forwards a scheduler partial failure when no diffs succeeded', async function () {
        const failingError = new Error('release diff failed');
        const skipped = { packageName: 'later', reason: 'An earlier dependency generation failed' };
        const bundle = versionedPublishBundleFixture('package-a', '1.0.0');
        const prepared = prepareReleasePackageFixture(buildAndPublishResultFixture(bundle));

        const result = await runReleaseDiffStage({
            artifactsBuilder: {
                collectContents() {
                    return [];
                }
            },
            scheduler: {
                async runIndependentSchedule() {
                    return Result.err({ skipped: [ skipped ], succeededGenerations: [], failures: [ failingError ] });
                }
            }
        }, [ [ prepared ] ]);

        if (result.isOk) {
            assert.fail('expected a partial failure');
        }
        assertDeepSubset(result, {
            error: {
                skipped: [ skipped ],
                failures: [ failingError ],
                succeeded: []
            }
        });
    });
});
