import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PackageConfiguration } from './configuration.ts';
import { resolvePackageRoots } from './root-configuration-validation.ts';

function packageConfiguration(overrides: Partial<PackageConfiguration>): PackageConfiguration {
    return {
        name: 'package-a',
        roots: { main: { javaScript: 'index.js' } },
        sourcesFolder: 'source',
        ...overrides
    };
}

function surfaceIssues(configuration: PackageConfiguration): readonly string[] {
    const result = resolvePackageRoots(configuration);
    assert.ok(result.isErr);
    return result.error;
}

suite('root-config-validation', function () {
    test('accepts distinct JSON and declaration-only roots without treating them as duplicate JavaScript paths', function () {
        const result = resolvePackageRoots(packageConfiguration({
            roots: { config: { json: 'config.json' }, types: { declarationFile: 'index.d.ts' } },
            packageInterface: {
                modules: [ { root: 'config', export: './config.json' }, { root: 'types', export: '.' } ]
            }
        }));
        assert.ok(result.isOk);
        assert.strictEqual(result.value.surface.mode, 'explicit');
    });

    test('a file-only configuration resolves with no roots', function () {
        const result = resolvePackageRoots(packageConfiguration({ roots: {} }));
        assert.ok(result.isOk);
        const { roots, surface } = result.value;
        assert.deepStrictEqual({ roots, surface }, { roots: {}, surface: { mode: 'files' } });
    });

    test('uses the only root for a single-root implicit package', function () {
        const result = resolvePackageRoots(packageConfiguration({}));
        assert.ok(result.isOk);
        assert.deepStrictEqual(result.value.surface, { mode: 'implicit', defaultModuleRoot: 'main' });
    });

    test('resolvePackageRoots requires defaultModuleRoot when an implicit package has multiple roots', function () {
        const result = surfaceIssues(
            packageConfiguration({ roots: { main: { javaScript: 'index.js' }, extra: { javaScript: 'extra.js' } } })
        );

        assert.deepStrictEqual(result, [
            'Package "package-a" must define defaultModuleRoot when multiple roots exist'
        ]);
    });

    test('resolvePackageRoots reports an unknown defaultModuleRoot for an implicit package', function () {
        const result = surfaceIssues(
            packageConfiguration({ roots: { main: { javaScript: 'index.js' } }, defaultModuleRoot: 'missing' })
        );

        assert.deepStrictEqual(result, [ 'Package "package-a" references unknown defaultModuleRoot "missing"' ]);
    });

    test('rejects inherited root names in both surface modes', function () {
        assert.deepStrictEqual(
            surfaceIssues(packageConfiguration({ defaultModuleRoot: 'constructor' })),
            [ 'Package "package-a" references unknown defaultModuleRoot "constructor"' ]
        );

        const explicitIssues = surfaceIssues(packageConfiguration({
            packageInterface: { modules: [ { root: 'constructor', export: '.' } ] }
        }));
        assert.ok(
            explicitIssues.includes('Package "package-a" module export "." references unknown root "constructor"')
        );
    });

    test('resolvePackageRoots reports duplicate javascript targets across roots', function () {
        const result = surfaceIssues(
            packageConfiguration({ roots: { a: { javaScript: 'index.js' }, b: { javaScript: 'index.js' } } })
        );

        assert.ok(result.includes('Package "package-a" maps both root "a" and "b" to "index.js"'));
    });

    suite('explicit surface validation', function () {
        test('reports legacy exposure issues in module, executable, private, then unused-root order', function () {
            const result = surfaceIssues(packageConfiguration({
                roots: { main: { javaScript: 'index.js' }, unused: { javaScript: 'unused.js' } },
                packageInterface: {
                    modules: [ { root: 'main', export: '.' }, { root: 'missing', export: '.' } ],
                    executables: [ { root: 'missing', name: 'run' }, { root: 'main', name: 'run' } ],
                    privateRoots: [ 'main', 'absent', 'main' ]
                }
            }));

            assert.deepStrictEqual(result, [
                'Package "package-a" module export "." references unknown root "missing"',
                'Package "package-a" declares duplicate export key "."',
                'Package "package-a" bin "run" references unknown root "missing"',
                'Package "package-a" declares duplicate bin name "run"',
                'Package "package-a" root "main" cannot be both public and private',
                'Package "package-a" private root "absent" references unknown root "absent"',
                'Package "package-a" declares duplicate private root "main"',
                'Package "package-a" root "main" cannot be both public and private',
                'Package "package-a" defines unused root "unused" in explicit mode'
            ]);
        });

        test('resolvePackageRoots reports explicit module exports that reference unknown roots', function () {
            const result = surfaceIssues(
                packageConfiguration({
                    roots: { main: { javaScript: 'index.js' } },
                    packageInterface: { modules: [ { root: 'missing', export: '.' } ] }
                })
            );

            assert.ok(
                result.some(
                    function (issue) {
                        return issue.includes('module export "."') &&
                            issue.includes('references unknown root "missing"');
                    }
                )
            );
        });

        test('resolvePackageRoots reports duplicate explicit export keys', function () {
            const result = surfaceIssues(
                packageConfiguration({
                    roots: { main: { javaScript: 'index.js' }, extra: { javaScript: 'extra.js' } },
                    packageInterface: {
                        modules: [
                            { root: 'main', export: '.' },
                            { root: 'extra', export: '.' }
                        ]
                    }
                })
            );

            assert.ok(result.some(function (issue) {
                return issue.includes('duplicate export key "."');
            }));
        });

        test('resolvePackageRoots reports an unused root in explicit mode', function () {
            const result = surfaceIssues(
                packageConfiguration({
                    roots: { main: { javaScript: 'index.js' }, unused: { javaScript: 'unused.js' } },
                    packageInterface: { modules: [ { root: 'main', export: '.' } ] }
                })
            );

            assert.ok(result.some(function (issue) {
                return issue.includes('unused root "unused"');
            }));
        });

        test('resolvePackageRoots reports a private root that conflicts with a public export', function () {
            const result = surfaceIssues(
                packageConfiguration({
                    roots: { main: { javaScript: 'index.js' } },
                    packageInterface: {
                        modules: [ { root: 'main', export: '.' } ],
                        privateRoots: [ 'main' ]
                    }
                })
            );

            assert.ok(result.some(function (issue) {
                return issue.includes('cannot be both public and private');
            }));
        });
    });
});
