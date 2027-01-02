import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createDependencies } from '../../test-libraries/release-pull-request-handler-test-support.ts';
import { runReleasePullRequestHandler } from './release-pull-request-handler.ts';

suite('release-pull-request-handler spinners', function () {
    test('stops the spinners when the command finishes', async function () {
        const events: string[] = [];
        const { dependencies } = createDependencies({
            flags: { command: 'maintain', noDryRun: false, releasePullRequestNumber: undefined }
        });

        await runReleasePullRequestHandler({
            ...dependencies,
            spinnerRenderer: {
                stopAll() {
                    events.push('stop');
                }
            }
        });

        assert.deepStrictEqual(events, [ 'stop' ]);
    });
});
