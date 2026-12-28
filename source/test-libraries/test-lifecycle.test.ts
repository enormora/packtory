import assert from 'node:assert';
import { Context, Test, suite, test } from 'mocha';
import { mochaHooks } from './test-lifecycle.ts';

suite('unit test lifecycle', function () {
    test('releases completed callbacks that retain previous Mocha runs', function () {
        const context = new Context();
        const finish = function (): undefined {
            return undefined;
        };
        const completedTest = new Test('completed', finish);
        completedTest.callback = finish;
        context.currentTest = completedTest;
        const cleanup = mochaHooks.afterEach;
        if (typeof cleanup !== 'function') {
            assert.fail('Expected a single cleanup hook');
        }
        cleanup.call(context, finish);

        assert.strictEqual(completedTest.callback, undefined);
    });

    test('rejects requests that bypass an injected fetch', async function () {
        await assert.rejects(fetch('https://unit-test.invalid'), function isBlockedRequest(error: unknown) {
            return error instanceof TypeError && error.cause instanceof Error &&
                Reflect.get(error.cause, 'code') === 'UND_MOCK_ERR_MOCK_NOT_MATCHED';
        });
    });
});
