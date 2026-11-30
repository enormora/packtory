import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createWorklist } from './worklist.ts';

suite('worklist', function () {
    test('an empty worklist yields no items', function () {
        const worklist = createWorklist<number>([]);

        assert.deepStrictEqual(Array.from(worklist), []);
    });

    test('yields initial and scheduled items in order', function () {
        const worklist = createWorklist([ 1 ]);
        worklist.schedule(2);
        worklist.scheduleAll([ 3, 4 ]);

        assert.deepStrictEqual(Array.from(worklist), [ 1, 2, 3, 4 ]);
    });

    test('consumes undefined and preserves pending work after a traversal stops early', function () {
        const worklist = createWorklist([ undefined, 'main' ]);
        const first = Iterator.from(worklist).take(1);
        assert.deepStrictEqual(Array.from(first), [ undefined ]);
        worklist.schedule('worker');

        assert.deepStrictEqual(Array.from(worklist), [ 'main', 'worker' ]);
        assert.deepStrictEqual(Array.from(worklist), []);
    });

    test('schedule can add more work after the current queue is exhausted', function () {
        const worklist = createWorklist([ 'main' ]);

        assert.deepStrictEqual(Array.from(worklist), [ 'main' ]);

        worklist.schedule('late');

        assert.deepStrictEqual(Array.from(worklist), [ 'late' ]);
    });
});
