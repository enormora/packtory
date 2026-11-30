import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    analyzedBundle as createAnalyzedBundle,
    analyzedBundleResource,
    externalDependency as createReferencedDependency,
    standardVersionedBundle,
    versionedBundle
} from '../test-libraries/bundle-fixtures.ts';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import type { PackageInterface } from '../configuration/package-interface.ts';
import type { MainPackageManifest } from '../configuration/package-manifest.ts';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import {
    buildVersionedBundle,
    type BuildVersionedBundleOptions,
    type VersionedBundle
} from './versioned-bundle.ts';

type BuildOverrides = Partial<BuildVersionedBundleOptions> & {
    readonly mainPackageManifest?: MainPackageManifest;
};

function buildOptions(overrides: BuildOverrides = {}): BuildVersionedBundleOptions {
    return {
        bundle: createAnalyzedBundle(),
        version: '1.2.3',
        mainPackageManifest: { type: 'module' },
        bundleDependencies: [],
        bundlePeerDependencies: [],
        additionalPackageManifestAttributes: {},
        allowMutableSpecifiers: [],
        ...overrides
    };
}

function explicitCommandLineInterfaceBundle(packageInterface: PackageInterface): AnalyzedBundle {
    return createAnalyzedBundle({
        roots: {
            commandLineInterface: {
                javaScript: {
                    inputFilePath: '/source/cli.js',
                    targetFilePath: 'cli.js',
                    content: '#!/usr/bin/env node\nconsole.log("commandLineInterface");\n',
                    isExecutable: true
                }
            }
        },
        surface: {
            mode: 'explicit',
            packageInterface
        }
    });
}

function assertCommandLineInterfaceMainFile(result: VersionedBundle): void {
    assert.deepStrictEqual(result.mainFile, {
        inputFilePath: '/source/cli.js',
        targetFilePath: 'cli.js',
        content: '#!/usr/bin/env node\nconsole.log("commandLineInterface");\n',
        isExecutable: true
    });
}

suite('versioned-bundle', function () {
    test('buildVersionedBundle() preserves JSON content without a main or types file', function () {
        const contents = [ analyzedBundleResource('/source/base.json', { targetFilePath: 'base.json' }) ];
        const { bundle: result } = buildVersionedBundle(buildOptions({
            bundle: createAnalyzedBundle({ roots: {}, surface: { mode: 'files' }, contents })
        }));
        assert.partialDeepStrictEqual(result, {
            mainFile: undefined,
            exportsField: { './base.json': './base.json' },
            contents,
            dependencies: {},
            peerDependencies: {}
        });
        assert.strictEqual(Object.hasOwn(result, 'typesMainFile'), false);
        assert.strictEqual(Object.hasOwn(result, 'executableField'), false);
    });

    test('buildVersionedBundle() uses the representative root as the main and types files', function () {
        const { bundle: result } = buildVersionedBundle(
            buildOptions({ additionalPackageManifestAttributes: { custom: true } })
        );

        assert.deepStrictEqual(result, standardVersionedBundle({ additionalAttributes: { custom: true } }));
    });

    test('buildVersionedBundle() groups bundle dependencies and peer dependencies by package name', function () {
        const { bundle: result } = buildVersionedBundle(
            buildOptions({
                bundle: createAnalyzedBundle({
                    linkedBundleDependencies: new Map([
                        [ 'bundle-dependency', createReferencedDependency('bundle-dependency') ],
                        [ 'peer-dependency', createReferencedDependency('peer-dependency') ]
                    ])
                }),
                bundleDependencies: [
                    versionedBundle({
                        name: 'bundle-dependency',
                        version: '2.0.0',
                        mainFile: { inputFilePath: '/source/dep.js', targetFilePath: 'dep.js' }
                    })
                ],
                bundlePeerDependencies: [
                    versionedBundle({
                        name: 'peer-dependency',
                        version: '3.0.0',
                        mainFile: { inputFilePath: '/source/peer.js', targetFilePath: 'peer.js' }
                    })
                ]
            })
        );

        assert.partialDeepStrictEqual(result, {
            dependencies: { 'bundle-dependency': '2.0.0' },
            peerDependencies: { 'peer-dependency': '3.0.0' }
        });
    });

    test('buildVersionedBundle() omits the importsField when no #imports survive', function () {
        const { bundle: result } = buildVersionedBundle(buildOptions());

        assert.strictEqual(result.importsField, undefined);
    });

    test('buildVersionedBundle() exposes the bin field and omits typesMainFile for an explicit bin-only surface', function () {
        const { bundle: result } = buildVersionedBundle(
            buildOptions({
                bundle: explicitCommandLineInterfaceBundle({
                    executables: [ { root: 'commandLineInterface', name: 'package-a' } ]
                })
            })
        );

        assertCommandLineInterfaceMainFile(result);
        assert.deepStrictEqual(result.executableField, { 'package-a': './cli.js' });
        assert.strictEqual(Object.hasOwn(result, 'executableField'), true);
        assert.strictEqual(Object.hasOwn(result, 'typesMainFile'), false);
    });

    test('buildVersionedBundle() reads a root shared by exports and executables once', function () {
        const bundle = explicitCommandLineInterfaceBundle({
            modules: [ { root: 'commandLineInterface', export: '.' } ],
            executables: [ { root: 'commandLineInterface', name: 'package-a' } ]
        });
        const root = bundle.roots.commandLineInterface;
        assertDefined(root, 'Expected the command line root');
        let rootReads = 0;
        const { bundle: result } = buildVersionedBundle(buildOptions({
            bundle: {
                ...bundle,
                roots: {
                    get commandLineInterface() {
                        rootReads += 1;
                        return root;
                    }
                }
            }
        }));

        assert.strictEqual(rootReads, 1);
        assertCommandLineInterfaceMainFile(result);
        const { exportsField, executableField } = result;
        assert.deepStrictEqual({ exportsField, executableField }, {
            exportsField: { '.': { import: './cli.js' } },
            executableField: { 'package-a': './cli.js' }
        });
    });

    test('buildVersionedBundle() throws when an implicit surface references an unknown defaultModuleRoot', function () {
        assert.throws(function () {
            buildVersionedBundle(
                buildOptions({
                    bundle: createAnalyzedBundle({
                        roots: {},
                        surface: { mode: 'implicit', defaultModuleRoot: 'missing' }
                    })
                })
            );
        }, /^Error: Package "package-a" references unknown root "missing"$/u);
    });

    test('buildVersionedBundle() throws when an explicit module entry references an unknown root', function () {
        assert.throws(function () {
            buildVersionedBundle(
                buildOptions({
                    bundle: createAnalyzedBundle({
                        roots: {},
                        surface: {
                            mode: 'explicit',
                            packageInterface: { modules: [ { root: 'missing', export: '.' } ] }
                        }
                    })
                })
            );
        }, /^Error: Package "package-a" references unknown root "missing"$/u);
    });

    test('buildVersionedBundle() exposes the imports field for surviving #imports specifiers', function () {
        const { bundle: result } = buildVersionedBundle(
            buildOptions({
                bundle: createAnalyzedBundle({
                    contents: [
                        analyzedBundleResource('/source/index.js', {
                            content: 'export { foo } from "#foo";\n'
                        })
                    ]
                }),
                mainPackageManifest: { type: 'module', imports: { '#foo': './source/foo.js' } }
            })
        );

        assert.deepStrictEqual(result.importsField, { '#foo': './source/foo.js' });
    });
});
