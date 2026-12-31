import assert from 'node:assert';
import { suite, test } from 'mocha';
import { isNpmRegistry } from './npm-registry.ts';

suite('npm registry', function () {
    test('recognizes the canonical npm registry', function () {
        assert.strictEqual(isNpmRegistry('https://registry.npmjs.org/'), true);
    });

    test('uses the npm registry when no address is configured', function () {
        assert.strictEqual(isNpmRegistry(undefined), true);
    });

    test('rejects another registry', function () {
        assert.strictEqual(isNpmRegistry('https://internal.example.com/'), false);
    });
});
