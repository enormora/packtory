import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Result } from 'true-myth';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import {
    type ConfigurationInput,
    expectCyclicError,
    fooPackage,
    packageWithDependencies,
    withRegistry
} from '../test-libraries/validation-test-support.ts';
import { validateConfiguration } from './validation.ts';

function configurationWithCommonAdditionalFiles(additionalFiles: readonly unknown[]): ConfigurationInput {
    return withRegistry({
        commonPackageSettings: {
            sourcesFolder: 'foo',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' },
            additionalFiles
        },
        packages: [ fooPackage() ]
    });
}

function assertCommonAdditionalFiles(
    configuration: ConfigurationInput,
    expectedAdditionalFiles: readonly { readonly inputFilePath: string; readonly targetFilePath: string; }[]
): void {
    const result = validateConfiguration(configuration);

    assert.strictEqual(result.isOk, true);
    assert.deepStrictEqual(
        result.value.packtoryConfiguration.commonPackageSettings?.additionalFiles,
        expectedAdditionalFiles
    );
}

suite('validation package graph', function () {
    suite('effective source settings', function () {
        test('uses the common manifest only for packages without their own manifest', function () {
            const shared = { type: 'module', dependencies: { shared: '1.0.0' } };
            const override = { type: 'module', dependencies: { own: '2.0.0' } };
            const result = validateConfiguration(withRegistry({
                commonPackageSettings: { mainPackageManifest: shared, publishSettings: { access: 'public' } },
                packages: [
                    { ...fooPackage('first'), sourcesFolder: 'first-source', mainPackageManifest: override },
                    { ...fooPackage('second'), sourcesFolder: 'second-source', mainPackageManifest: undefined }
                ]
            }));
            assert.ok(result.isOk);
            assert.partialDeepStrictEqual(result.value.packageGenerations, [ [
                { name: 'first', sourcesFolder: 'first-source', mainPackageManifest: override },
                { name: 'second', sourcesFolder: 'second-source', mainPackageManifest: shared }
            ] ]);
            assert.strictEqual(result.value.packtoryConfiguration.packages[1]?.mainPackageManifest, undefined);
        });

        test('uses the common source folder only for packages without their own folder', function () {
            const ownManifest = { type: 'module', dependencies: { own: '2.0.0' } };
            const result = validateConfiguration(withRegistry({
                commonPackageSettings: { sourcesFolder: 'shared-source', publishSettings: { access: 'public' } },
                packages: [
                    { ...fooPackage('first'), sourcesFolder: 'first-source', mainPackageManifest: ownManifest },
                    { ...fooPackage('second'), sourcesFolder: undefined, mainPackageManifest: ownManifest }
                ]
            }));
            assert.ok(result.isOk);
            assert.partialDeepStrictEqual(result.value.packageGenerations, [ [
                { name: 'first', sourcesFolder: 'first-source', mainPackageManifest: ownManifest },
                { name: 'second', sourcesFolder: 'shared-source', mainPackageManifest: ownManifest }
            ] ]);
            assert.strictEqual(result.value.packtoryConfiguration.packages[1]?.sourcesFolder, undefined);
        });
    });

    test('schedules explicit packages with a single resolved surface', function () {
        const packageInterface = { modules: [ { root: 'main', export: '.' } ] };
        const result = validateConfiguration(withRegistry({
            packages: [ { ...fooPackage('package-a'), packageInterface } ]
        }));

        assert.ok(result.isOk);
        const scheduled = result.value.packageGenerations[0]?.[0];
        assertDefined(scheduled, 'Expected an explicit package in the first generation');
        assert.deepStrictEqual(scheduled.surface, { mode: 'explicit', packageInterface });
        assert.strictEqual(Object.hasOwn(scheduled, 'packageInterface'), false);
        assert.deepStrictEqual(result.value.packtoryConfiguration.packages[0]?.packageInterface, packageInterface);
    });

    test('schedules the bundle dependency closure in declaration order without duplicates', function () {
        const config = withRegistry({
            packages: [
                {
                    ...packageWithDependencies('app', 'bundleDependencies', [ 'b', 'c' ]),
                    bundlePeerDependencies: [ 'peer' ]
                },
                packageWithDependencies('b', 'bundleDependencies', [ 'shared' ]),
                packageWithDependencies('c', 'bundlePeerDependencies', [ 'shared', 'last' ]),
                fooPackage('peer'),
                fooPackage('shared'),
                fooPackage('last'),
                fooPackage('unrelated')
            ]
        });

        const result = validateConfiguration(config);
        assert.ok(result.isOk);
        assert.partialDeepStrictEqual(result.value.packageGenerations.at(-1), [
            { name: 'app', bundleDependencyClosureNames: [ 'b', 'c', 'peer', 'shared', 'last' ] }
        ]);
    });

    suite('duplicate packages and dependency cycles', function () {
        test('returns the issues when the given config doesn’t match the schema', function () {
            const result = validateConfiguration({ not: 'valid' });
            assert.deepStrictEqual(result, Result.err([ 'invalid value doesn’t match expected union' ]));
        });

        suite('additional file aliases', function () {
            test('normalizes common additional file sourceFilePath aliases', function () {
                assertCommonAdditionalFiles(
                    configurationWithCommonAdditionalFiles([ {
                        sourceFilePath: 'LICENSE',
                        targetFilePath: 'LICENSE'
                    } ]),
                    [ { inputFilePath: 'LICENSE', targetFilePath: 'LICENSE' } ]
                );
            });

            test('keeps common additional file inputFilePath values', function () {
                assertCommonAdditionalFiles(
                    configurationWithCommonAdditionalFiles([ { inputFilePath: 'LICENSE', targetFilePath: 'LICENSE' } ]),
                    [ { inputFilePath: 'LICENSE', targetFilePath: 'LICENSE' } ]
                );
            });

            test('rejects additional file entries with sourceFilePath and inputFilePath', function () {
                const result = validateConfiguration(
                    configurationWithCommonAdditionalFiles([
                        { sourceFilePath: 'legacy.md', inputFilePath: 'current.md', targetFilePath: 'readme.md' }
                    ])
                );

                assert.deepStrictEqual(
                    result,
                    Result.err([
                        'at commonPackageSettings.additionalFiles[0]: unexpected additional property: "sourceFilePath"'
                    ])
                );
            });

            test('rejects malformed additional file alias entries without throwing', function () {
                const result = validateConfiguration(configurationWithCommonAdditionalFiles([ null ]));

                assert.deepStrictEqual(result, Result.err([ 'invalid value doesn’t match expected union' ]));
            });

            test('normalizes package additional file sourceFilePath aliases', function () {
                const result = validateConfiguration(
                    withRegistry({
                        packages: [
                            {
                                ...fooPackage(),
                                additionalFiles: [ { sourceFilePath: 'readme.md', targetFilePath: 'readme.md' } ]
                            }
                        ]
                    })
                );

                assert.strictEqual(result.isOk, true);
                assert.deepStrictEqual(result.value.packageConfigurations.foo?.additionalFiles, [
                    { inputFilePath: 'readme.md', targetFilePath: 'readme.md' }
                ]);
            });
        });

        test('returns an issue when a package with the same name exists twice', function () {
            const result = validateConfiguration(withRegistry({ packages: [ fooPackage(), fooPackage() ] }));

            assert.deepStrictEqual(result, Result.err([ 'Duplicate package definition with the name "foo"' ]));
        });

        test('validates the last declaration of a duplicated package for graph diagnostics', function () {
            const result = validateConfiguration(withRegistry({
                packages: [
                    { ...fooPackage(), defaultModuleRoot: 'missing' },
                    fooPackage()
                ]
            }));

            assert.deepStrictEqual(result, Result.err([ 'Duplicate package definition with the name "foo"' ]));
        });

        test('returns two issues when packages with the same name exists thrice', function () {
            const result = validateConfiguration(
                withRegistry({ packages: [ fooPackage(), fooPackage(), fooPackage() ] })
            );

            assert.deepStrictEqual(
                result,
                Result.err([
                    'Duplicate package definition with the name "foo"',
                    'Duplicate package definition with the name "foo"'
                ])
            );
        });

        test('returns two issues when there are two duplicated package names', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [ fooPackage(), fooPackage(), fooPackage('bar'), fooPackage('bar') ]
                })
            );

            assert.deepStrictEqual(
                result,
                Result.err([
                    'Duplicate package definition with the name "foo"',
                    'Duplicate package definition with the name "bar"'
                ])
            );
        });

        test('returns an issue when there is a cycle per bundleDependencies', function () {
            expectCyclicError(
                [
                    packageWithDependencies('a', 'bundleDependencies', [ 'b' ]),
                    packageWithDependencies('b', 'bundleDependencies', [ 'a' ])
                ],
                'a→b→a'
            );
        });

        test('returns an issue when there is a long cycle per bundleDependencies', function () {
            expectCyclicError(
                [
                    packageWithDependencies('a', 'bundleDependencies', [ 'd' ]),
                    packageWithDependencies('b', 'bundleDependencies', [ 'a' ]),
                    packageWithDependencies('c', 'bundleDependencies', [ 'b' ]),
                    packageWithDependencies('d', 'bundleDependencies', [ 'c' ])
                ],
                'a→d→c→b→a'
            );
        });

        test('returns an issue when there is a cycle per bundlePeerDependencies', function () {
            expectCyclicError(
                [
                    packageWithDependencies('a', 'bundlePeerDependencies', [ 'b' ]),
                    packageWithDependencies('b', 'bundlePeerDependencies', [ 'a' ])
                ],
                'a→b→a'
            );
        });

        test('returns an issue when there is a cycle per bundleDependencies and bundlePeerDependencies', function () {
            expectCyclicError(
                [
                    packageWithDependencies('a', 'bundleDependencies', [ 'b' ]),
                    packageWithDependencies('b', 'bundlePeerDependencies', [ 'a' ])
                ],
                'a→b→a'
            );
        });
    });

    suite('dependency references and package interfaces', function () {
        test('returns an issue when a package depends on itself', function () {
            expectCyclicError([ packageWithDependencies('a', 'bundleDependencies', [ 'a' ]) ], 'a→a');
        });

        test('returns an issue when a package bundle dependency does not exit', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [ { name: 'a', roots: { main: { javaScript: 'foo' } }, bundleDependencies: [ 'b' ] } ]
                })
            );

            assert.deepStrictEqual(result, Result.err([ 'Bundle dependency "b" referenced in "a" does not exist' ]));
        });

        test('returns an issue when a package bundle peer dependency does not exit', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [ { name: 'a', roots: { main: { javaScript: 'foo' } }, bundlePeerDependencies: [ 'b' ] } ]
                })
            );

            assert.deepStrictEqual(
                result,
                Result.err([ 'Bundle peer dependency "b" referenced in "a" does not exist' ])
            );
        });

        test('returns an issue when two roots point at the same js file', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [
                        {
                            name: 'foo',
                            roots: {
                                main: { javaScript: 'index.js' },
                                alias: { javaScript: 'index.js' }
                            },
                            defaultModuleRoot: 'main'
                        }
                    ]
                })
            );

            assert.deepStrictEqual(
                result,
                Result.err([ 'Package "foo" maps both root "main" and "alias" to "index.js"' ])
            );
        });

        test('returns an issue when implicit packages define multiple roots without defaultModuleRoot', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [
                        {
                            name: 'foo',
                            roots: {
                                main: { javaScript: 'index.js' },
                                feature: { javaScript: 'feature.js' }
                            }
                        }
                    ]
                })
            );

            assert.deepStrictEqual(
                result,
                Result.err([ 'Package "foo" must define defaultModuleRoot when multiple roots exist' ])
            );
        });

        test('returns an issue when implicit packages reference an unknown defaultModuleRoot', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [
                        {
                            name: 'foo',
                            roots: { main: { javaScript: 'index.js' } },
                            defaultModuleRoot: 'missing'
                        }
                    ]
                })
            );

            assert.deepStrictEqual(
                result,
                Result.err([ 'Package "foo" references unknown defaultModuleRoot "missing"' ])
            );
        });

        test('returns an issue when a package combines defaultModuleRoot with packageInterface', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [
                        {
                            name: 'foo',
                            roots: { main: { javaScript: 'index.js' } },
                            defaultModuleRoot: 'main',
                            packageInterface: {
                                modules: [ { root: 'main', export: '.' } ]
                            }
                        }
                    ]
                })
            );

            assert.deepStrictEqual(
                result,
                Result.err([
                    'Package "foo" cannot combine defaultModuleRoot with packageInterface; remove defaultModuleRoot in explicit mode'
                ])
            );
        });

        test('reports explicit root errors alongside conflicting root selection settings', function () {
            const result = validateConfiguration(withRegistry({
                packages: [ {
                    ...fooPackage(),
                    roots: { main: { javaScript: 'index.js' } },
                    defaultModuleRoot: 'main',
                    packageInterface: { modules: [ { root: 'missing', export: '.' } ] }
                } ]
            }));

            assert.deepStrictEqual(
                result,
                Result.err([
                    'Package "foo" cannot combine defaultModuleRoot with packageInterface; ' +
                    'remove defaultModuleRoot in explicit mode',
                    'Package "foo" module export "." references unknown root "missing"',
                    'Package "foo" defines unused root "main" in explicit mode'
                ])
            );
        });

        test('returns issues when explicit modules reference unknown roots or declare duplicate export keys', function () {
            const result = validateConfiguration(
                withRegistry({
                    packages: [
                        {
                            name: 'foo',
                            roots: {
                                main: { javaScript: 'index.js' },
                                helper: { javaScript: 'helper.js' }
                            },
                            packageInterface: {
                                modules: [
                                    { root: 'missing', export: '.' },
                                    { root: 'main', export: '.' }
                                ]
                            }
                        }
                    ]
                })
            );

            assert.deepStrictEqual(
                result,
                Result.err([
                    'Package "foo" module export "." references unknown root "missing"',
                    'Package "foo" declares duplicate export key "."',
                    'Package "foo" defines unused root "helper" in explicit mode'
                ])
            );
        });
    });
});
