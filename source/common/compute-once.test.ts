import assert from 'node:assert';
import { suite, test } from 'mocha';
import { computeOnce } from './compute-once.ts';

suite('compute-once', function () {
    test('returns the computed value when the key is unknown', function () {
        const result = computeOnce(new Map<string, string>(), 'key', function () {
            return 'computed';
        });

        assert.strictEqual(result, 'computed');
    });

    test('returns the stored value without computing it again', function () {
        const cache = new Map<string, Readonly<Record<string, unknown>>>();
        const first = computeOnce(cache, 'key', function () {
            return {};
        });
        const second = computeOnce(cache, 'key', function () {
            return {};
        });

        assert.strictEqual(second, first);
    });

    test('treats a stored false as a known value', function () {
        const result = computeOnce(new Map([ [ 'key', false ] ]), 'key', function () {
            return true;
        });

        assert.strictEqual(result, false);
    });

    test('computes a separate value for every key', function () {
        const cache = new Map([ [ 'first', 1 ] ]);
        const result = computeOnce(cache, 'second', function () {
            return 2;
        });

        assert.strictEqual(result, 2);
    });
});
