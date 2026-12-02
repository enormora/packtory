import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PackageConfiguration, PacktoryConfigurationWithoutRegistry } from '../configuration/configuration.ts';
import { checkBundle, fakeCheckRunner } from '../test-libraries/check-fixtures.ts';
import {
    analyzedBundleResource,
    versionedBundleWithManifest,
    externalDependencyAtPaths
} from '../test-libraries/bundle-fixtures.ts';
import { validConfigurationWithoutRegistryFixture } from '../test-libraries/configuration-fixtures.ts';
import { createLinkedBundle, createResolveOptions } from '../test-libraries/package-processor-test-support.ts';
import type { BuildVersionedBundleOptions, VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import { publicResolvedPackages, type ResolvedPackage } from './resolved-package.ts';
import { buildChecksResult, type CheckEvaluationDependencies } from './resolved-package-checks.ts';

function createUnusedCheckDependencies(): CheckEvaluationDependencies {
    return {
        runChecks: fakeCheckRunner(),
        versionManager: {
            addVersion() {
                throw new Error(
                    'versionManager.addVersion should not run for checks that do not need generated packages'
                );
            }
        }
    };
}

function packageConfiguration(
    name: string,
    overrides: Partial<PackageConfiguration> = {}
): PacktoryConfigurationWithoutRegistry['packages'][number] {
    return { name, roots: {}, ...overrides };
}

function resolvedPackage(name: string, analyzedBundle: ResolvedPackage['analyzedBundle']): ResolvedPackage {
    return { analyzedBundle, resolveOptions: { ...createResolveOptions(), name } };
}

function duplicateResolvedPackages(): readonly ResolvedPackage[] {
    return [
        resolvedPackage('package-a', checkBundle('package-a', [ 'shared.ts' ])),
        resolvedPackage('package-b', checkBundle('package-b', [ 'shared.ts' ]))
    ];
}

function bundleWithExternal(dependencyName: string): ResolvedPackage['analyzedBundle'] {
    return {
        ...checkBundle('package-a', [ 'shared.ts' ]),
        externalDependencies: new Map([ [ dependencyName, externalDependencyAtPaths(dependencyName, [ '/x' ]) ] ])
    };
}

async function runSinglePackageChecks(
    configuration: Partial<PacktoryConfigurationWithoutRegistry>,
    analyzedBundle: ResolvedPackage['analyzedBundle']
): Promise<Awaited<ReturnType<typeof buildChecksResult>>> {
    return await buildChecksResult(
        createUnusedCheckDependencies(),
        validConfigurationWithoutRegistryFixture(configuration),
        [ resolvedPackage('package-a', analyzedBundle) ]
    );
}

function createPublishedPackageWithManifest(packageName: string): VersionedBundleWithManifest {
    return versionedBundleWithManifest({
        name: packageName,
        version: '0.0.0',
        contents: [
            analyzedBundleResource('index.js', {
                targetFilePath: 'index.js',
                content: 'export const value = 1;\n'
            }),
            analyzedBundleResource('index.d.ts', {
                targetFilePath: 'index.d.ts',
                content: 'export declare const value = 1;\n'
            })
        ],
        mainFile: {
            inputFilePath: 'index.js',
            targetFilePath: 'index.js',
            content: 'export const value = 1;\n'
        },
        typesMainFile: {
            inputFilePath: 'index.d.ts',
            targetFilePath: 'index.d.ts',
            content: 'export declare const value = 1;\n'
        },
        manifestFile: {
            filePath: 'package.json',
            content: JSON.stringify({
                name: packageName,
                version: '0.0.0',
                type: 'module',
                exports: {
                    '.': {
                        types: './index.d.ts',
                        import: './index.js'
                    }
                }
            }),
            isExecutable: false
        },
        packageManifest: {
            name: packageName,
            version: '0.0.0'
        }
    });
}

type RecordedPublishedPackageInputs = {
    readonly addVersionCalls: readonly BuildVersionedBundleOptions[];
    readonly dependencies: CheckEvaluationDependencies;
};

function recordPublishedPackageInputs(): RecordedPublishedPackageInputs {
    const addVersionCalls: BuildVersionedBundleOptions[] = [];
    return {
        addVersionCalls,
        dependencies: {
            runChecks: fakeCheckRunner(),
            versionManager: {
                addVersion(options: BuildVersionedBundleOptions) {
                    addVersionCalls.push(options);
                    return createPublishedPackageWithManifest('package-a');
                }
            }
        }
    };
}

suite('resolved-package', function () {
    suite('check inputs', function () {
        test('pairs each generated package with its analyzed bundle and source folder', async function () {
            const packages = [ 'package-a', 'package-b' ].map(function (name) {
                return {
                    ...resolvedPackage(name, checkBundle(name, [])),
                    resolveOptions: { ...createResolveOptions(), name, sourcesFolder: `/source/${name}` }
                };
            });
            let calls = 0;
            const result = await buildChecksResult(
                {
                    ...recordPublishedPackageInputs().dependencies,
                    async runChecks(input) {
                        calls += 1;
                        assert.deepStrictEqual(
                            Array.from(input.publishedPackages?.values() ?? [], function ({ bundle, sourceFolder }) {
                                return [ bundle.name, sourceFolder ];
                            }),
                            [
                                [ 'package-a', '/source/package-a' ],
                                [ 'package-b', '/source/package-b' ]
                            ]
                        );
                        return [];
                    }
                },
                validConfigurationWithoutRegistryFixture({
                    checks: { nodeEngineCompatibility: { enabled: true } },
                    packages: packages.map(function ({ resolveOptions }) {
                        return packageConfiguration(resolveOptions.name);
                    })
                }),
                packages
            );
            assert.strictEqual(result.isOk, true);
            assert.strictEqual(calls, 1);
        });

        test('buildChecksResult threads per-package check settings to the runner so cross-package consent suppresses issues', async function () {
            const consent = { noDuplicatedFiles: { allowList: [ 'shared.ts' ] } };

            const result = await buildChecksResult(
                createUnusedCheckDependencies(),
                validConfigurationWithoutRegistryFixture({
                    checks: { noDuplicatedFiles: { enabled: true } },
                    packages: [
                        packageConfiguration('package-a', { checks: consent }),
                        packageConfiguration('package-b', { checks: consent })
                    ]
                }),
                duplicateResolvedPackages()
            );

            assert.strictEqual(result.isOk, true);
        });
    });

    suite('public resolved packages', function () {
        test('public packages expose unique referencing paths for each dependency', function () {
            const references = [
                { targetFilePath: 'z.js', sourceSpecifier: 'dep/a', emittedSpecifier: 'dep/a' },
                { targetFilePath: 'a.js', sourceSpecifier: 'dep', emittedSpecifier: 'dep' },
                { targetFilePath: 'z.js', sourceSpecifier: 'dep/b', emittedSpecifier: 'dep/b' }
            ] as const;
            const dependencies = new Map([ [ 'dep', { name: 'dep', references } ] ]);
            const bundle = {
                ...checkBundle('package-a', []),
                externalDependencies: dependencies,
                linkedBundleDependencies: dependencies
            };

            const [ published ] = publicResolvedPackages([ resolvedPackage('package-a', bundle) ]);
            const expected = { name: 'dep', references, referencedFrom: [ 'z.js', 'a.js' ] };
            assert.strictEqual(published?.name, 'package-a');
            assert.deepStrictEqual(published.analyzedBundle.externalDependencies.get('dep'), expected);
            assert.deepStrictEqual(published.analyzedBundle.linkedBundleDependencies.get('dep'), expected);
        });

        test('projects declared roots on the package and its bundled dependencies', function () {
            const resolved = resolvedPackage('package-a', checkBundle('package-a', []));
            const [ published ] = publicResolvedPackages([ {
                ...resolved,
                resolveOptions: {
                    ...resolved.resolveOptions,
                    bundleDependencies: [ createLinkedBundle('dep') ],
                    bundlePeerDependencies: [ createLinkedBundle('peer') ]
                }
            } ]);
            assert.strictEqual(published?.name, 'package-a');
            assert.strictEqual(Object.hasOwn(published.analyzedBundle, 'rootLayout'), false);
            assert.deepStrictEqual(published.analyzedBundle.surface, { mode: 'implicit', defaultModuleRoot: 'main' });
            for (const dependency of [
                ...published.resolveOptions.bundleDependencies,
                ...published.resolveOptions.bundlePeerDependencies
            ]) {
                assert.strictEqual(Object.hasOwn(dependency, 'rootLayout'), false);
                assert.deepStrictEqual(Object.keys(dependency.roots), [ 'main' ]);
            }
        });
    });

    suite('resolved package checks', function () {
        test('buildChecksResult returns an Ok holding the resolved packages when no checks are configured', async function () {
            const resolvedPackages: readonly ResolvedPackage[] = [];

            const result = await buildChecksResult(
                createUnusedCheckDependencies(),
                validConfigurationWithoutRegistryFixture({}),
                resolvedPackages
            );

            if (!result.isOk) {
                assert.fail('expected checks result to succeed');
            }
            assert.strictEqual(result.value, resolvedPackages);
        });

        test('buildChecksResult returns a checks failure carrying every issue produced by a configured rule', async function () {
            const result = await buildChecksResult(
                createUnusedCheckDependencies(),
                validConfigurationWithoutRegistryFixture({
                    checks: { noDuplicatedFiles: { enabled: true } },
                    packages: [ packageConfiguration('package-a'), packageConfiguration('package-b') ]
                }),
                duplicateResolvedPackages()
            );

            if (!result.isErr) {
                assert.fail('expected checks result to fail');
            }
            assert.deepStrictEqual(result.error, {
                type: 'checks',
                issues: [ 'File "shared.ts" is included in multiple packages: package-a, package-b' ]
            });
        });

        test('buildChecksResult falls back to commonPackageSettings.mainPackageManifest when the package does not override it', async function () {
            const result = await runSinglePackageChecks(
                {
                    commonPackageSettings: {
                        mainPackageManifest: { type: 'module', dependencies: { 'runtime-dep': '1.0.0' } }
                    },
                    checks: { noDevelopmentDependencyImports: { enabled: true } },
                    packages: [ packageConfiguration('package-a') ]
                },
                bundleWithExternal('runtime-dep')
            );

            assert.strictEqual(result.isOk, true);
        });

        test('buildChecksResult flags a dev-only import detected through the common mainPackageManifest fallback', async function () {
            const result = await runSinglePackageChecks(
                {
                    commonPackageSettings: {
                        mainPackageManifest: { type: 'module', devDependencies: { 'dev-dep': '1.0.0' } }
                    },
                    checks: { noDevelopmentDependencyImports: { enabled: true } },
                    packages: [ packageConfiguration('package-a') ]
                },
                bundleWithExternal('dev-dep')
            );

            if (!result.isErr) {
                assert.fail('expected checks result to fail');
            }
            assert.deepStrictEqual(result.error, {
                type: 'checks',
                issues: [
                    'Package "package-a" imports "dev-dep" which is only declared in devDependencies of the main package.json'
                ]
            });
        });

        test('buildChecksResult prefers the package-level mainPackageManifest over commonPackageSettings.mainPackageManifest', async function () {
            const result = await runSinglePackageChecks(
                {
                    commonPackageSettings: {
                        mainPackageManifest: { type: 'module', devDependencies: { 'runtime-dep': '1.0.0' } }
                    },
                    checks: { noDevelopmentDependencyImports: { enabled: true } },
                    packages: [
                        packageConfiguration('package-a', {
                            mainPackageManifest: { type: 'module', dependencies: { 'runtime-dep': '1.0.0' } }
                        })
                    ]
                },
                bundleWithExternal('runtime-dep')
            );

            assert.strictEqual(result.isOk, true);
        });

        suite('generated check packages', function () {
            test('materializes generated packages for node engine compatibility checks', async function () {
                const { addVersionCalls, dependencies } = recordPublishedPackageInputs();
                const result = await buildChecksResult(
                    dependencies,
                    validConfigurationWithoutRegistryFixture({
                        checks: { nodeEngineCompatibility: { enabled: true } },
                        packages: [ packageConfiguration('package-a') ]
                    }),
                    [ resolvedPackage('package-a', checkBundle('package-a', [ 'index.js' ])) ]
                );
                assert.strictEqual(result.isOk, true);
                assert.strictEqual(addVersionCalls.length, 1);
            });

            test('buildChecksResult materializes generated packages when typeScriptIntegrity is enabled', async function () {
                const analyzedBundle = checkBundle('package-a', [ 'index.js' ]);
                const { addVersionCalls, dependencies } = recordPublishedPackageInputs();
                const result = await buildChecksResult(
                    dependencies,
                    validConfigurationWithoutRegistryFixture({
                        checks: { typeScriptIntegrity: { enabled: true } },
                        packages: [ packageConfiguration('package-a') ]
                    }),
                    [
                        {
                            analyzedBundle,
                            resolveOptions: {
                                ...createResolveOptions(),
                                mainPackageManifest: { type: 'module' },
                                bundleDependencies: [ createLinkedBundle('bundle-dependency') ],
                                bundlePeerDependencies: [ createLinkedBundle('bundle-peer-dependency') ],
                                additionalPackageManifestAttributes: {},
                                allowMutableSpecifiers: []
                            }
                        }
                    ]
                );

                assert.strictEqual(result.isOk, true);
                assert.strictEqual(addVersionCalls.length, 1);
                assert.deepStrictEqual(addVersionCalls[0], {
                    bundle: analyzedBundle,
                    version: '0.0.0',
                    mainPackageManifest: { type: 'module' },
                    bundleDependencies: [ { name: 'bundle-dependency', version: '0.0.0' } ],
                    bundlePeerDependencies: [ { name: 'bundle-peer-dependency', version: '0.0.0' } ],
                    additionalPackageManifestAttributes: {},
                    allowMutableSpecifiers: []
                });
            });

            test('buildChecksResult materializes generated packages when noUnexposedExecutables is enabled', async function () {
                const analyzedBundle = checkBundle('package-a', [ 'index.js' ]);
                const { addVersionCalls, dependencies } = recordPublishedPackageInputs();
                const result = await buildChecksResult(
                    dependencies,
                    validConfigurationWithoutRegistryFixture({
                        checks: { noUnexposedExecutables: { enabled: true } },
                        packages: [ packageConfiguration('package-a') ]
                    }),
                    [
                        {
                            analyzedBundle,
                            resolveOptions: {
                                ...createResolveOptions(),
                                mainPackageManifest: { type: 'module' },
                                bundleDependencies: [],
                                bundlePeerDependencies: [],
                                additionalPackageManifestAttributes: {},
                                allowMutableSpecifiers: []
                            }
                        }
                    ]
                );

                assert.strictEqual(result.isOk, true);
                assert.strictEqual(addVersionCalls.length, 1);
            });
        });

        test('buildChecksResult reports generated package errors as check issues', async function () {
            const result = await buildChecksResult(
                {
                    runChecks: fakeCheckRunner(),
                    versionManager: {
                        addVersion() {
                            throw new Error('Package "package-a" exposes substituted module "./internal.js"');
                        }
                    }
                },
                validConfigurationWithoutRegistryFixture({
                    checks: { typeScriptIntegrity: { enabled: true } },
                    packages: [ packageConfiguration('package-a') ]
                }),
                [ resolvedPackage('package-a', checkBundle('package-a', [ 'index.js' ])) ]
            );

            if (!result.isErr) {
                assert.fail('expected checks result to fail');
            }
            assert.deepStrictEqual(result.error, {
                type: 'checks',
                issues: [ 'Package "package-a" exposes substituted module "./internal.js"' ]
            });
        });

        test('buildChecksResult includes substitution public module usage in generated check packages', async function () {
            const packageBundle = checkBundle('package-a', [ 'index.js', 'lib/internal.js' ]);
            const consumerBundle = checkBundle('package-b', [ 'index.js' ]);
            const { addVersionCalls, dependencies } = recordPublishedPackageInputs();
            const result = await buildChecksResult(
                dependencies,
                validConfigurationWithoutRegistryFixture({
                    checks: { typeScriptIntegrity: { enabled: true } },
                    packages: [ packageConfiguration('package-a'), packageConfiguration('package-b') ]
                }),
                [
                    {
                        analyzedBundle: packageBundle,
                        resolveOptions: {
                            ...createResolveOptions(),
                            mainPackageManifest: { type: 'module' },
                            bundleDependencies: [],
                            bundlePeerDependencies: [],
                            additionalPackageManifestAttributes: {},
                            allowMutableSpecifiers: []
                        }
                    },
                    resolvedPackage('package-b', {
                        ...consumerBundle,
                        contents: [
                            analyzedBundleResource('index.js', {
                                content: 'import "package-a/lib/internal.js";\n',
                                targetFilePath: 'index.js'
                            })
                        ]
                    })
                ]
            );

            assert.strictEqual(result.isOk, true);
            assert.strictEqual(addVersionCalls.length, 2);
            assert.deepStrictEqual(addVersionCalls[0], {
                bundle: packageBundle,
                version: '0.0.0',
                mainPackageManifest: { type: 'module' },
                bundleDependencies: [],
                bundlePeerDependencies: [],
                additionalPackageManifestAttributes: {},
                allowMutableSpecifiers: [],
                substitutionPublicModuleSourcePaths: new Set([ 'lib/internal.js' ])
            });
        });
    });
});
