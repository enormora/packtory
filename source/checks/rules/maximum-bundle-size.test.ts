import assert from 'node:assert';
import { suite, test } from 'mocha';
import { emptyCheckContext } from '../../test-libraries/check-fixtures.ts';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import { analyzedBundle, analyzedBundleResource } from '../../test-libraries/bundle-fixtures.ts';
import { checkBundleSize } from './maximum-bundle-size.ts';
import { checkRuleSchemas } from './rule-schemas.ts';

const maximumBundleSizeSchemas = checkRuleSchemas.maximumBundleSize;

function bundleWithBytes(name: string): AnalyzedBundle {
    return analyzedBundle({
        name,
        contents: [ analyzedBundleResource(`/${name}/index.js`, { content: 'a'.repeat(100) }) ]
    });
}

async function runWithGlobalAndOverride(globalBytes: number, override: number): Promise<readonly string[]> {
    return await checkBundleSize({
        bundles: [ bundleWithBytes('a') ],
        settings: { maximumBundleSize: { enabled: true, bytes: globalBytes } },
        perPackageSettings: new Map([ [ 'a', { maximumBundleSize: { bytes: override } } ] ])
    });
}

suite('max-bundle-size', function () {
    suite('disabled and empty settings', function () {
        test('rule definition exposes name, schemas and a run function', function () {
            assert.strictEqual(maximumBundleSizeSchemas.name, 'maximumBundleSize');
            assert.strictEqual(typeof checkBundleSize, 'function');
        });

        test('returns no issues when settings are missing', async function () {
            const result = await checkBundleSize({
                bundles: [ bundleWithBytes('a') ],
                settings: undefined,
                ...emptyCheckContext()
            });

            assert.deepStrictEqual(result, []);
        });

        test('returns no issues when the rule is disabled', async function () {
            const result = await checkBundleSize({
                bundles: [ bundleWithBytes('a') ],
                settings: { maximumBundleSize: { enabled: false, bytes: 10 } },
                ...emptyCheckContext()
            });

            assert.deepStrictEqual(result, []);
        });

        test('returns no issues when neither global nor per-package threshold is set', async function () {
            const result = await checkBundleSize({
                bundles: [ bundleWithBytes('a') ],
                settings: { maximumBundleSize: { enabled: true } },
                ...emptyCheckContext()
            });

            assert.deepStrictEqual(result, []);
        });
    });

    suite('global thresholds', function () {
        test('reports a bundle exceeding the global threshold', async function () {
            const result = await checkBundleSize({
                bundles: [ bundleWithBytes('a') ],
                settings: { maximumBundleSize: { enabled: true, bytes: 50 } },
                ...emptyCheckContext()
            });

            assert.deepStrictEqual(result, [
                'Package "a" exceeds the maximum bundle size: 100 bytes (limit: 50 bytes)'
            ]);
        });

        test('passes a bundle exactly at the threshold', async function () {
            const result = await checkBundleSize({
                bundles: [ bundleWithBytes('a') ],
                settings: { maximumBundleSize: { enabled: true, bytes: 100 } },
                ...emptyCheckContext()
            });

            assert.deepStrictEqual(result, []);
        });
    });

    test('per-package bytes overrides the global default upward', async function () {
        assert.deepStrictEqual(await runWithGlobalAndOverride(50, 1000), []);
    });

    test('per-package bytes overrides the global default downward', async function () {
        assert.deepStrictEqual(await runWithGlobalAndOverride(1000, 50), [
            'Package "a" exceeds the maximum bundle size: 100 bytes (limit: 50 bytes)'
        ]);
    });

    test('per-package bytes acts as the threshold when no global default is set', async function () {
        const result = await checkBundleSize({
            bundles: [ bundleWithBytes('a'), bundleWithBytes('b') ],
            settings: { maximumBundleSize: { enabled: true } },
            perPackageSettings: new Map([ [ 'a', { maximumBundleSize: { bytes: 50 } } ] ])
        });

        assert.deepStrictEqual(result, [ 'Package "a" exceeds the maximum bundle size: 100 bytes (limit: 50 bytes)' ]);
    });

    test('falls back to the global default when the per-package entry has no maximumBundleSize key', async function () {
        const result = await checkBundleSize({
            bundles: [ bundleWithBytes('a') ],
            settings: { maximumBundleSize: { enabled: true, bytes: 50 } },
            perPackageSettings: new Map([ [ 'a', {} ] ])
        });

        assert.deepStrictEqual(result, [ 'Package "a" exceeds the maximum bundle size: 100 bytes (limit: 50 bytes)' ]);
    });

    test('measures bundle size as the UTF-8 byte length of every resource’s content', async function () {
        const bundle = analyzedBundle({
            name: 'multi',
            contents: [
                analyzedBundleResource('/multi/a.js', { content: 'ä' }),
                analyzedBundleResource('/multi/b.js', { content: 'ab' })
            ]
        });

        const result = await checkBundleSize({
            bundles: [ bundle ],
            settings: { maximumBundleSize: { enabled: true, bytes: 3 } },
            ...emptyCheckContext()
        });

        assert.deepStrictEqual(result, [ 'Package "multi" exceeds the maximum bundle size: 4 bytes (limit: 3 bytes)' ]);
    });

    suite('maximumBundleSize schemas', function () {
        test('accepts supported global settings', function () {
            assert.strictEqual(
                maximumBundleSizeSchemas.globalSchema.safeParse({ enabled: true, bytes: 42 }).success,
                true
            );
        });

        test('accepts supported package settings', function () {
            assert.strictEqual(maximumBundleSizeSchemas.perPackageSchema.safeParse({ bytes: 42 }).success, true);
        });
    });
});
