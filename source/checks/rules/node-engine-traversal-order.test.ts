import assert from 'node:assert';
import { suite, test } from 'mocha';
import { analyzedBundle, externalDependency } from '../../test-libraries/bundle-fixtures.ts';
import {
    engineCheckInput,
    engineFileManager,
    enginePackage
} from '../../test-libraries/node-engine-fixtures.ts';
import { createNodeEngineCompatibilityRule } from './node-engine-compatibility.ts';

suite('Node engine traversal diagnostics', function () {
    test('checks distinct generated siblings independently', async function () {
        const rule = createNodeEngineCompatibilityRule({ fileManager: engineFileManager({}, {}, Array.of<string>()) });
        const fields = { engines: { node: '>=22' }, dependencies: { first: '*', second: '*' } };
        const issues = await rule.run({
            ...engineCheckInput(fields),
            packages: new Map([
                [
                    'root',
                    enginePackage(
                        analyzedBundle({
            name: 'root',
            linkedBundleDependencies: new Map([
                [ 'first', externalDependency('first', [ 'index.js' ]) ],
                [ 'second', externalDependency('second', [ 'index.js' ]) ]
            ])
                        }),
                        fields,
                        '/repo/source'
                    )
            ],
                [ 'first', enginePackage(analyzedBundle({ name: 'first' }), {}, '/first') ],
                [
                    'second',
                    enginePackage(analyzedBundle({ name: 'second' }), { engines: { node: '>=24' } }, '/second')
                ]
            ])
        });
        assert.deepStrictEqual(issues, [
            'Package "root" failed Node engine compatibility via root -> second@1.0.0: ' +
            'engines.node ">=22" is not a subset of ">=24"'
        ]);
    });

    test('reads generated roots in package-name order regardless of bundle order', async function () {
        const reads: string[] = [];
        const rule = createNodeEngineCompatibilityRule({
            fileManager: engineFileManager(
                {
                    '/a/node_modules/direct': { engines: { node: '>=24' } },
                    '/b/node_modules/direct': { engines: { node: '>=24' } }
                },
                {},
                reads
            )
        });
        const fields = { engines: { node: '>=22' }, dependencies: { direct: '*' } };
        const issues = await rule.run({
            ...engineCheckInput({}),
            packages: new Map([
                [ 'b', enginePackage(analyzedBundle({ name: 'b' }), fields, '/b/source') ],
                [ 'a', enginePackage(analyzedBundle({ name: 'a' }), fields, '/a/source') ]
            ])
        });
        assert.strictEqual(issues.length, 2);
        assert.deepStrictEqual(reads, [ '/a/node_modules/direct/package.json', '/b/node_modules/direct/package.json' ]);
    });

    test('sorts issue chains independently of breadth-first discovery order', async function () {
        const rule = createNodeEngineCompatibilityRule({
            fileManager: engineFileManager(
                {
                    '/repo/node_modules/a': { dependencies: { leaf: '*' } },
                    '/repo/node_modules/b': { engines: { node: '>=24' } },
                    '/repo/node_modules/leaf': { engines: { node: '>=24' } }
                },
                {},
                Array.of<string>()
            )
        });
        const issues = await rule.run(
            engineCheckInput({ engines: { node: '>=22' }, dependencies: { b: '*', a: '*' } })
        );
        assert.deepStrictEqual(issues, [
            'Package "root" failed Node engine compatibility via root -> a -> leaf: ' +
            'engines.node ">=22" is not a subset of ">=24"',
            'Package "root" failed Node engine compatibility via root -> b: ' +
            'engines.node ">=22" is not a subset of ">=24"'
        ]);
    });

    test('diagnoses invalid dependency names before attempting to resolve package paths', async function () {
        const rule = createNodeEngineCompatibilityRule({ fileManager: engineFileManager({}, {}, Array.of<string>()) });
        const issues = await rule.run(engineCheckInput({ engines: { node: '>=22' }, dependencies: { 'dep@1': '*' } }));
        assert.deepStrictEqual(issues, [
            'Package "root" failed Node engine compatibility via root: ' +
            'Error: Invalid dependency name "dep@1"'
        ]);
    });
});
