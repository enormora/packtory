import assert from 'node:assert';
import { suite, test } from 'mocha';
import { plainRoot, rootWithSource } from '../test-libraries/package-surface-fixtures.ts';
import { bindPackageRootLayout, packageRoots, type SurfaceSource } from './manifest-surface.ts';
import { getRoot, rootTargetFilePaths } from './root-registry.ts';

function entryTargetPaths(bundle: SurfaceSource): readonly string[] {
    const layout = bindPackageRootLayout(bundle);
    return Array.from(rootTargetFilePaths(packageRoots(layout).entryRoots));
}

suite('root-registry', function () {
    test('entry paths include JSON and declaration-only roots', function () {
        assert.deepStrictEqual(
            entryTargetPaths({
                name: 'data',
                roots: {
                    data: {
                        json: {
                            inputFilePath: '/source/data.json',
                            targetFilePath: 'data.json',
                            content: '{}',
                            isExecutable: false
                        }
                    },
                    types: { declarationFile: { inputFilePath: '/source/index.d.ts', targetFilePath: 'index.d.ts' } }
                },
                surface: { mode: 'implicit', defaultModuleRoot: 'data' }
            }),
            [ 'data.json', 'index.d.ts' ]
        );
    });

    test('entry paths reject unknown roots referenced by an explicit surface', function () {
        assert.throws(function () {
            return entryTargetPaths({
                name: 'data',
                roots: {},
                surface: {
                    mode: 'explicit',
                    packageInterface: { modules: [ { root: 'missing', export: '.' } ] }
                }
            });
        }, { message: 'Package "data" references unknown root "missing"' });
    });

    test('file-only packages have no code entry roots', function () {
        assert.deepStrictEqual(
            entryTargetPaths({ name: 'package-a', roots: {}, surface: { mode: 'files' } }),
            []
        );
    });

    suite('named root lookup', function () {
        test('getRoot returns the root for a known id', function () {
            const root = rootWithSource('/source/index.js', 'index.js');

            assert.strictEqual(getRoot({ name: 'package-a', roots: { main: root } }, 'main'), root);
        });

        test('getRoot throws when the id is not present', function () {
            assert.throws(function () {
                getRoot(
                    { name: 'package-a', roots: { main: rootWithSource('/source/index.js', 'index.js') } },
                    'missing'
                );
            }, /^Error: Package "package-a" references unknown root "missing"$/u);
        });

        test('getRoot rejects an inherited property and accepts an explicitly declared root of the same name', function () {
            const root = rootWithSource('/source/index.js', 'index.js');
            assert.throws(function () {
                getRoot({ name: 'package-a', roots: { main: root } }, 'constructor');
            }, { message: 'Package "package-a" references unknown root "constructor"' });

            assert.strictEqual(getRoot({ name: 'package-a', roots: { constructor: root } }, 'constructor'), root);
        });
    });

    test('entry paths include every root file in implicit mode', function () {
        const result = entryTargetPaths({
            name: 'package-a',
            roots: { main: plainRoot('index.js'), worker: plainRoot('worker.js') },
            surface: { mode: 'implicit', defaultModuleRoot: 'main' }
        });

        assert.deepStrictEqual(result, [ 'index.js', 'worker.js' ]);
    });

    test('entry paths include explicit module roots', function () {
        const result = entryTargetPaths({
            name: 'package-a',
            roots: { main: plainRoot('index.js') },
            surface: { mode: 'explicit', packageInterface: { modules: [ { root: 'main', export: '.' } ] } }
        });

        assert.deepStrictEqual(result, [ 'index.js' ]);
    });

    test('entry paths include explicit bin roots', function () {
        const result = entryTargetPaths({
            name: 'package-a',
            roots: { commandLineInterface: plainRoot('cli.js') },
            surface: {
                mode: 'explicit',
                packageInterface: { executables: [ { root: 'commandLineInterface', name: 'package-a' } ] }
            }
        });

        assert.deepStrictEqual(result, [ 'cli.js' ]);
    });

    test('entry paths include explicit privateRoots alongside public roots', function () {
        const result = entryTargetPaths({
            name: 'package-a',
            roots: { main: plainRoot('index.js'), worker: plainRoot('worker.js') },
            surface: {
                mode: 'explicit',
                packageInterface: {
                    modules: [ { root: 'main', export: '.' } ],
                    privateRoots: [ 'worker' ]
                }
            }
        });

        assert.deepStrictEqual(result, [ 'index.js', 'worker.js' ]);
    });

    test('entry paths deduplicate a root referenced by both modules and executables', function () {
        const result = entryTargetPaths({
            name: 'package-a',
            roots: { shared: plainRoot('shared.js') },
            surface: {
                mode: 'explicit',
                packageInterface: {
                    modules: [ { root: 'shared', export: '.' } ],
                    executables: [ { root: 'shared', name: 'package-a' } ]
                }
            }
        });

        assert.deepStrictEqual(result, [ 'shared.js' ]);
    });
});
