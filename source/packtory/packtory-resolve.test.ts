import assert from 'node:assert';
import { suite, test } from 'mocha';
import { assertDeepSubset } from '../test-libraries/deep-subset-assertion.ts';
import { validConfigurationFixture } from '../test-libraries/configuration-fixtures.ts';
import {
    emptyDeadCodeEliminator,
    unusedScheduler,
    failingScheduler,
    stubPackageProcessor,
    stubProgressBroadcaster
} from '../test-libraries/orchestrator-stub-fixtures.ts';
import { createResolveAndLinkAllValidated, type CheckDependencies } from './packtory-resolve.ts';

function happyDependencies(): CheckDependencies {
    return {
        async withAnalysisInputs(analyze) {
            return analyze();
        },
        deadCodeEliminator: emptyDeadCodeEliminator,
        packageProcessor: stubPackageProcessor,
        scheduler: unusedScheduler,
        progressBroadcaster: stubProgressBroadcaster,
        async runChecks() {
            return [];
        },
        versionManager: {
            addVersionWithSurface() {
                throw new Error(
                    'versionManager.addVersionWithSurface should not run when no generated package check is configured'
                );
            }
        }
    };
}

suite('packtory-resolve', function () {
    test('createResolveAndLinkAllValidated wraps scheduler failures into a resolve-partial failure', async function () {
        const dependencies = {
            ...happyDependencies(),
            scheduler: failingScheduler({
                skipped: [ { packageName: 'later', reason: 'An earlier dependency generation failed' } ],
                succeeded: [],
                failures: [ new Error('boom') ]
            })
        };
        const resolve = createResolveAndLinkAllValidated(dependencies);

        const result = await resolve(validConfigurationFixture());

        if (!result.isErr || result.error.type !== 'partial') {
            assert.fail('expected a partial failure');
        }
        assertDeepSubset(result, {
            error: {
                error: {
                    skipped: [ { packageName: 'later', reason: 'An earlier dependency generation failed' } ],
                    succeeded: [],
                    failures: {
                        length: 1
                    }
                }
            }
        });
        assert.strictEqual(result.error.error.failures[0].message, 'boom');
    });
});
