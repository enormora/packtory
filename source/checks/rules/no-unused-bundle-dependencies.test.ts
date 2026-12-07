import assert from 'node:assert';
import { suite, test } from 'mocha';
import { emptyCheckContext } from '../../test-libraries/check-fixtures.ts';
import type { AnalyzedBundle } from '../../dead-code-eliminator/analyzed-bundle.ts';
import type { ExternalDependency } from '../../dependency-scanner/external-dependencies.ts';
import { analyzedBundle, externalDependencyAtPaths } from '../../test-libraries/bundle-fixtures.ts';
import { checkUnusedBundleDependencies } from './no-unused-bundle-dependencies.ts';
import { checkRuleSchemas } from './rule-schemas.ts';

const noUnusedBundleDependenciesSchemas = checkRuleSchemas.noUnusedBundleDependencies;

function bundleWithLinkedDependencies(name: string, linked: readonly string[]): AnalyzedBundle {
    return analyzedBundle({
        name,
        linkedBundleDependencies: new Map<string, ExternalDependency>(
            linked.map(function (dependencyName) {
                return [ dependencyName, externalDependencyAtPaths(dependencyName, [ `/${name}/index.js` ]) ];
            })
        )
    });
}

const enabled = { noUnusedBundleDependencies: { enabled: true } };

suite('no-unused-bundle-dependencies', function () {
    suite('disabled and missing package data', function () {
        test('rule definition exposes name, schemas and a run function', function () {
            assert.strictEqual(noUnusedBundleDependenciesSchemas.name, 'noUnusedBundleDependencies');
            assert.strictEqual(typeof checkUnusedBundleDependencies, 'function');
        });

        test('returns no issues when settings are missing', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []) ],
                settings: undefined,
                ...emptyCheckContext(),
                packageConfigurations: { a: { bundleDependencies: [ 'unused' ] } }
            });

            assert.deepStrictEqual(result, []);
        });

        test('returns no issues when the rule is disabled', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []) ],
                settings: { noUnusedBundleDependencies: { enabled: false } },
                ...emptyCheckContext(),
                packageConfigurations: { a: { bundleDependencies: [ 'unused' ] } }
            });

            assert.deepStrictEqual(result, []);
        });

        test('returns no issues when packageConfigurations is omitted entirely', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []) ],
                settings: enabled,
                ...emptyCheckContext()
            });

            assert.deepStrictEqual(result, []);
        });

        test('returns no issues when no entry exists in packageConfigurations for the bundle', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []) ],
                settings: enabled,
                ...emptyCheckContext(),
                packageConfigurations: {}
            });

            assert.deepStrictEqual(result, []);
        });

        test('returns no issues when the package declares no bundle dependencies', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []) ],
                settings: enabled,
                ...emptyCheckContext(),
                packageConfigurations: { a: {} }
            });

            assert.deepStrictEqual(result, []);
        });
    });

    suite('declared dependency usage', function () {
        test('reports a declared bundleDependency that is never substituted', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []) ],
                settings: enabled,
                ...emptyCheckContext(),
                packageConfigurations: { a: { bundleDependencies: [ 'unused' ] } }
            });

            assert.deepStrictEqual(result, [ 'Unused bundle dependency "unused" declared by package "a"' ]);
        });

        test('reports a declared bundlePeerDependency that is never substituted', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []) ],
                settings: enabled,
                ...emptyCheckContext(),
                packageConfigurations: { a: { bundlePeerDependencies: [ 'unused-peer' ] } }
            });

            assert.deepStrictEqual(result, [ 'Unused bundle peer dependency "unused-peer" declared by package "a"' ]);
        });

        test('does not report a declared bundleDependency that was substituted', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', [ 'used' ]) ],
                settings: enabled,
                ...emptyCheckContext(),
                packageConfigurations: { a: { bundleDependencies: [ 'used' ] } }
            });

            assert.deepStrictEqual(result, []);
        });

        test('reports a mix of unused regular and peer dependencies for the same package', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', [ 'used' ]) ],
                settings: enabled,
                ...emptyCheckContext(),
                packageConfigurations: {
                    a: { bundleDependencies: [ 'used', 'orphan' ], bundlePeerDependencies: [ 'orphan-peer' ] }
                }
            });

            assert.deepStrictEqual(result, [
                'Unused bundle dependency "orphan" declared by package "a"',
                'Unused bundle peer dependency "orphan-peer" declared by package "a"'
            ]);
        });

        test('iterates every bundle independently', async function () {
            const result = await checkUnusedBundleDependencies({
                bundles: [ bundleWithLinkedDependencies('a', []), bundleWithLinkedDependencies('b', [ 'used' ]) ],
                settings: enabled,
                ...emptyCheckContext(),
                packageConfigurations: {
                    a: { bundleDependencies: [ 'unused-a' ] },
                    b: { bundleDependencies: [ 'used' ] }
                }
            });

            assert.deepStrictEqual(result, [ 'Unused bundle dependency "unused-a" declared by package "a"' ]);
        });
    });
});
