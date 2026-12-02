import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createSeedStore } from './seed-store.ts';

suite('seed-store', function () {
    test('createSeedStore returns an empty seed map', function () {
        const store = createSeedStore();
        assert.strictEqual(store.seeds.size, 0);
    });

    test('register creates a new bundle entry on first insertion', function () {
        const store = createSeedStore();
        assert.strictEqual(store.register('package-a', 'seed-1'), true);
        assert.deepStrictEqual(new Set(store.seeds.get('package-a')), new Set([ 'seed-1' ]));
    });

    test('register appends to an existing bundle entry without replacing earlier seeds', function () {
        const store = createSeedStore();
        assert.strictEqual(store.register('package-a', 'seed-1'), true);
        assert.strictEqual(store.register('package-a', 'seed-2'), true);
        assert.deepStrictEqual(new Set(store.seeds.get('package-a')), new Set([ 'seed-1', 'seed-2' ]));
    });

    test('register reports duplicate seeds within the same bundle', function () {
        const store = createSeedStore();
        assert.strictEqual(store.register('package-a', 'seed-1'), true);
        assert.strictEqual(store.register('package-a', 'seed-1'), false);
        assert.deepStrictEqual(new Set(store.seeds.get('package-a')), new Set([ 'seed-1' ]));
    });

    test('register keeps seeds for different bundles isolated', function () {
        const store = createSeedStore();
        store.register('package-a', 'seed-a');
        store.register('package-b', 'seed-b');
        assert.deepStrictEqual(new Set(store.seeds.get('package-a')), new Set([ 'seed-a' ]));
        assert.deepStrictEqual(new Set(store.seeds.get('package-b')), new Set([ 'seed-b' ]));
    });
});
