import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createFakeClock } from '../test-libraries/fake-clock.ts';

suite('fake-clock', function () {
    test('createFakeClock() exposes the initial timestamp and advances with tick()', function () {
        const clock = createFakeClock({ initialTimestamp: 10 });

        assert.strictEqual(clock.getCurrentTimeInMilliseconds(), 10);
        clock.tick(15);
        assert.strictEqual(clock.getCurrentTimeInMilliseconds(), 25);
    });

    test('createFakeClock() runs due handlers in order when time advances', function () {
        const clock = createFakeClock();
        const calls: string[] = [];

        clock.setTimeout(function () {
            calls.push('late');
        }, 10);
        clock.setTimeout(function () {
            calls.push('early');
        }, 5);

        clock.tick(5);
        assert.deepStrictEqual(calls, [ 'early' ]);

        clock.tick(5);
        assert.deepStrictEqual(calls, [ 'early', 'late' ]);
    });

    test('createFakeClock() runs zero-delay handlers immediately', function () {
        const clock = createFakeClock();
        const calls: string[] = [];

        clock.setTimeout(
            function (value: string) {
                calls.push(value);
            },
            0,
            'now'
        );

        assert.deepStrictEqual(calls, [ 'now' ]);
    });

    test('disposing a timer cancels only its scheduled handler', function () {
        const clock = createFakeClock();
        const calls: string[] = [];
        const cancelledTimeout = clock.setTimeout(function () {
            calls.push('cancelled');
        }, 10);
        clock.setTimeout(function () {
            calls.push('active');
        }, 10);

        cancelledTimeout[Symbol.dispose]();
        clock.tick(10);

        assert.deepStrictEqual(calls, [ 'active' ]);
    });

    test('createFakeClock() rejects negative delays', function () {
        const clock = createFakeClock();

        assert.throws(function () {
            clock.setTimeout(function () {
                return undefined;
            }, -1);
        }, /^Error: Invalid delay -1, must be greater than or equal to 0$/u);
    });

    test('createFakeClock() rejects non-finite delays', function () {
        const clock = createFakeClock();

        assert.throws(function () {
            clock.setTimeout(function () {
                return undefined;
            }, Number.POSITIVE_INFINITY);
        }, /^TypeError: Invalid delay, must be a finite number$/u);
    });
});
