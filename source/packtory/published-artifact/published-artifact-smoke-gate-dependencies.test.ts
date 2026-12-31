import assert from 'node:assert';
import path from 'node:path';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import type { VersionedBundleWithManifest } from '../../version-manager/versioned-bundle.ts';
import {
    assertRejectsWithMessages,
    bundle,
    createContext,
    matchingAnalyzedBundle,
    resource,
    sourceResource,
    sourceTreeResources,
    type SmokeGateContext,
    temporaryFolderPath,
    verify,
    withPackageManifest
} from '../../test-libraries/published-artifact-smoke-gate-fixtures.ts';

type PackageSourceDependencyContext = {
    readonly checkReadability: SinonSpy;
    readonly context: SmokeGateContext;
    readonly targetBundle: VersionedBundleWithManifest;
};

function assertReadabilityPaths(checkReadability: SinonSpy, paths: readonly string[]): void {
    assert.deepStrictEqual(
        checkReadability.getCalls().map(function (call) {
            return call.args[0] as string;
        }),
        paths
    );
}

function createPackageSourceDependencyContext(
    inputFilePath: string,
    dependencyPath: string
): PackageSourceDependencyContext {
    const checkReadability = fake(async function (sourcePath: string) {
        return { isReadable: sourcePath === dependencyPath };
    });
    const targetBundle = withPackageManifest(
        bundle({
            contents: [ sourceResource(inputFilePath, 'index.js') ]
        }),
        {
            dependencies: { external: '^2.0.0' }
        }
    );
    const context = createContext({
        fileManager: {
            checkReadability,
            setExecutable: fake.resolves(undefined),
            writeFile: fake.resolves(undefined)
        }
    });

    return { checkReadability, context, targetBundle };
}

suite('published artifact smoke gate dependency staging', function () {
    suite('dependency lookup work budgets', function () {
        test('does not resolve dependencies above the repository boundary', async function () {
            const { checkReadability, targetBundle } = createPackageSourceDependencyContext(
                '/repo/project/packages/app/source/index.js',
                path.join('/repo', 'node_modules', 'external')
            );
            const context = createContext({
                repositoryFolder: '/repo/project',
                fileManager: {
                    checkReadability,
                    setExecutable: fake.resolves(undefined),
                    writeFile: fake.resolves(undefined)
                }
            });

            await assertRejectsWithMessages(async function () {
                await verify(context.gate, targetBundle);
            }, [ 'dependency "external" is not installed' ]);

            assertReadabilityPaths(
                checkReadability,
                [
                    '/repo/project',
                    '/repo/project/packages/app/source',
                    '/repo/project/packages/app',
                    '/repo/project/packages'
                ]
                    .map(function (folder) {
                        return path.join(folder, 'node_modules', 'external');
                    })
            );
            assert.strictEqual(context.createTemporaryFolder.callCount, 0);
        });

        test('checks repository dependencies once regardless of source file count', async function () {
            const dependencyPath = path.join('/repo', 'node_modules', 'external');
            const { checkReadability, context, targetBundle } = createPackageSourceDependencyContext(
                '/repo/packages/app/source/index.js',
                dependencyPath
            );
            await verify(context.gate, {
                ...targetBundle,
                contents: [ ...targetBundle.contents, ...sourceTreeResources(64) ]
            });

            assertReadabilityPaths(checkReadability, [ dependencyPath ]);
            assert.strictEqual(context.linkDirectory.firstCall.args[0], dependencyPath);
        });

        test('checks each fallback folder once before staging', async function () {
            const dependencyPath = path.join('/repo', 'alternate', 'node_modules', 'external');
            const { checkReadability, context, targetBundle } = createPackageSourceDependencyContext(
                '/repo/packages/app/source/index.js',
                dependencyPath
            );
            await verify(context.gate, {
                ...targetBundle,
                contents: [
                    ...targetBundle.contents,
                    ...sourceTreeResources(64),
                    sourceResource('/repo/alternate/source/index.js', 'alternate.js')
                ]
            });
            const paths = [
                '/repo',
                '/repo/packages/app/source',
                '/repo/packages/app',
                '/repo/packages',
                '/repo/packages/app/source/deep',
                '/repo/alternate/source',
                '/repo/alternate'
            ]
                .map(function (folder) {
                    return path.join(folder, 'node_modules', 'external');
                });

            assertReadabilityPaths(checkReadability, paths);
            assert.strictEqual(context.linkDirectory.firstCall.args[0], dependencyPath);
        });

        test('checks a shared installed dependency once across staged packages', async function () {
            const targetBundle = withPackageManifest(bundle(), {
                dependencies: { external: '^2.0.0' }
            });
            const dependencyBundle = withPackageManifest(bundle({ name: 'package-b' }), {
                peerDependencies: { external: '^2.0.0' }
            });
            const context = createContext();

            await context.gate.verify({
                analyzedBundle: matchingAnalyzedBundle(targetBundle),
                bundle: targetBundle,
                extraFiles: [],
                dependencyBundles: [ dependencyBundle ]
            });

            assertReadabilityPaths(context.checkReadability, [ path.join('/repo', 'node_modules', 'external') ]);
        });
    });

    test('stages bundle dependencies and symlinks generated external dependencies', async function () {
        const targetBundle = withPackageManifest(bundle(), {
            dependencies: {
                'package-b': '1.0.0',
                external: '^2.0.0'
            }
        });
        const dependencyBundle = bundle({
            name: 'package-b',
            contents: [ resource('dependency.js') ],
            exportsField: { '.': { import: './dependency.js' } }
        });
        const context = createContext();

        await context.gate.verify({
            analyzedBundle: matchingAnalyzedBundle(targetBundle),
            bundle: targetBundle,
            extraFiles: [],
            dependencyBundles: [ dependencyBundle ]
        });

        assert.deepStrictEqual(context.linkDirectory.firstCall.args, [
            path.join('/repo', 'node_modules', 'external'),
            path.join(temporaryFolderPath, 'node_modules', 'external'),
            'dir'
        ]);
        assert.deepStrictEqual([ context.linkDirectory.callCount ], [ 1 ]);
        assert.ok(
            context.writeFile.getCalls().some(function (call) {
                return call.args[0] === path.join(temporaryFolderPath, 'node_modules', 'package-b', 'dependency.js');
            })
        );
    });

    test('stages transitive bundle dependencies', async function () {
        const targetBundle = withPackageManifest(bundle(), {
            dependencies: { 'package-b': '1.0.0' }
        });
        const dependencyBundle = withPackageManifest(
            bundle({
                name: 'package-b',
                contents: [ resource('dependency.js') ],
                exportsField: { '.': { import: './dependency.js' } }
            }),
            { dependencies: { 'package-c': '1.0.0' } }
        );
        const transitiveDependencyBundle = bundle({
            name: 'package-c',
            contents: [ resource('transitive-dependency.js') ],
            exportsField: { '.': { import: './transitive-dependency.js' } }
        });
        const context = createContext();

        await context.gate.verify({
            analyzedBundle: matchingAnalyzedBundle(targetBundle),
            bundle: targetBundle,
            extraFiles: [],
            dependencyBundles: [ dependencyBundle, transitiveDependencyBundle ]
        });

        assert.ok(
            context.writeFile.getCalls().some(function (call) {
                return call.args[0] === path.join(
                    temporaryFolderPath,
                    'node_modules',
                    'package-c',
                    'transitive-dependency.js'
                );
            })
        );
    });

    test('links shared external dependencies once across staged packages', async function () {
        const targetBundle = withPackageManifest(bundle(), {
            dependencies: { external: '^2.0.0' }
        });
        const dependencyBundle = withPackageManifest(
            bundle({
                name: 'package-b',
                contents: [ resource('dependency.js') ],
                exportsField: { '.': { import: './dependency.js' } }
            }),
            {
                dependencies: { external: '^2.0.0' }
            }
        );
        const context = createContext();

        await context.gate.verify({
            analyzedBundle: matchingAnalyzedBundle(targetBundle),
            bundle: targetBundle,
            extraFiles: [],
            dependencyBundles: [ dependencyBundle ]
        });

        assert.deepStrictEqual([
            context.linkDirectory.callCount,
            context.linkDirectory.firstCall.args
        ], [
            1,
            [
                path.join('/repo', 'node_modules', 'external'),
                path.join(temporaryFolderPath, 'node_modules', 'external'),
                'dir'
            ]
        ]);
    });

    test('links external dependencies from the package source tree', async function () {
        const dependencyPath = path.join('/fixture', 'node_modules', 'external');
        const { checkReadability, context, targetBundle } = createPackageSourceDependencyContext(
            '/fixture/source/index.js',
            dependencyPath
        );

        await verify(context.gate, targetBundle);

        assertReadabilityPaths(checkReadability, [
            path.join('/repo', 'node_modules', 'external'),
            path.join('/fixture', 'source', 'node_modules', 'external'),
            dependencyPath
        ]);
        assert.deepStrictEqual(context.linkDirectory.firstCall.args, [
            dependencyPath,
            path.join(temporaryFolderPath, 'node_modules', 'external'),
            'dir'
        ]);
    });

    test('stops relative source lookup before the working directory', async function () {
        const workingDirectoryDependency = path.join('node_modules', 'external');
        const { context, targetBundle } = createPackageSourceDependencyContext(
            path.join('packages', 'app', 'source', 'index.js'),
            workingDirectoryDependency
        );

        await assert.rejects(verify(context.gate, targetBundle), {
            message: 'Package "package-a" published artifact smoke check failed:\n' +
                '- Package "package-a" dependency "external" is not installed at "node_modules/external"'
        });
    });

    test('stops package source dependency lookup at the repository root', async function () {
        const dependencyPath = path.join('/repo', 'fixture', 'node_modules', 'external');
        const { checkReadability, context, targetBundle } = createPackageSourceDependencyContext(
            '/repo/fixture/source/index.js',
            dependencyPath
        );

        await verify(context.gate, targetBundle);

        assertReadabilityPaths(checkReadability, [
            path.join('/repo', 'node_modules', 'external'),
            path.join('/repo', 'fixture', 'source', 'node_modules', 'external'),
            dependencyPath
        ]);
        assert.deepStrictEqual(context.linkDirectory.firstCall.args, [
            dependencyPath,
            path.join(temporaryFolderPath, 'node_modules', 'external'),
            'dir'
        ]);
    });

    test('reports missing generated dependencies before staging', async function () {
        const targetBundle = withPackageManifest(bundle(), {
            dependencies: { missing: '^1.0.0' },
            peerDependencies: { 'missing-peer': '^2.0.0' }
        });
        const context = createContext({
            fileManager: {
                checkReadability: fake.resolves({ isReadable: false }),
                setExecutable: fake.resolves(undefined),
                writeFile: fake.resolves(undefined)
            }
        });

        await assertRejectsWithMessages(async function () {
            await verify(context.gate, targetBundle);
        }, [
            'dependency "missing" is not installed at "node_modules/missing"',
            'dependency "missing-peer" is not installed at "node_modules/missing-peer"'
        ]);
        assert.strictEqual(context.createTemporaryFolder.callCount, 0);
    });

    test('reports dead-code-elimination invariant failures before staging', async function () {
        const targetBundle = bundle({
            contents: [ resource('index.js', "import './missing.js';\nexport const value = 1;") ]
        });
        const context = createContext();

        await assertRejectsWithMessages(async function () {
            await verify(context.gate, targetBundle);
        }, [
            'Dead code elimination output invariant failed:',
            'index.js imports ./missing.js in runtime mode'
        ]);
        assert.strictEqual(context.createTemporaryFolder.callCount, 0);
    });

    test('falls back to the repository dependency location when it disappears after preflight', async function () {
        let reads = 0;
        const context = createContext({
            fileManager: {
                async checkReadability() {
                    reads += 1;
                    return { isReadable: reads === 1 };
                },
                setExecutable: fake.resolves(undefined),
                writeFile: fake.resolves(undefined)
            }
        });
        await verify(context.gate, withPackageManifest(bundle(), { dependencies: { external: '^1.0.0' } }));
        assert.deepStrictEqual(context.linkDirectory.firstCall.args, [
            path.join('/repo', 'node_modules', 'external'),
            path.join(temporaryFolderPath, 'node_modules', 'external'),
            'dir'
        ]);
    });
});
