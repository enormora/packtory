import assert from 'node:assert';
import { setTimeout as waitForTimer } from 'node:timers/promises';
import { suite, test } from 'mocha';
import { createClock } from '../../source/common/clock.ts';

suite('clock', function () {
    test('createClock() returns the current wall-clock time in milliseconds', function () {
        const clock = createClock();
        const before = Date.now();
        const currentTime = clock.getCurrentTimeInMilliseconds();
        const after = Date.now();
        assert.ok(currentTime >= before);
        assert.ok(currentTime <= after);
    });

    test('disposing a timer skips its callback', async function () {
        const timer = createClock().setTimeout(function () {
            assert.fail('A disposed timer ran');
        }, 0);

        timer[Symbol.dispose]();
        await waitForTimer(0);
    });
});
