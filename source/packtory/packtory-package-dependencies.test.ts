import assert from 'node:assert';
import { suite, test } from 'mocha';
import { bindFixtureRoots } from '../test-libraries/bundle-fixtures.ts';
import { mapDependencyGenerations } from '../directed-graph/graph.ts';
import {
    validateConfigurationWithoutRegistry,
    type ValidConfigurationWithoutRegistryResult
} from '../configuration/validation.ts';
import { createProgressBroadcaster } from '../progress/progress-broadcaster.ts';
import type { ExternalDependency } from '../dependency-scanner/external-dependencies.ts';
import type { LinkedBundle } from '../linker/linked-bundle.ts';
import { createScheduler } from './scheduler.ts';
import {
    createInspectPackageDependenciesValidated,
    type PackageDependencyInspectionDependencies
} from './packtory-package-dependencies.ts';

type PackageProcessor = PackageDependencyInspectionDependencies['packageProcessor'];
type DeadCodeEliminator = PackageDependencyInspectionDependencies['deadCodeEliminator'];

function targetPath(filePath: string): string {
    return filePath.replace(/^\/repo\//u, '');
}

function dependency(
    name: string,
    sourceSpecifier = name,
    emittedSpecifier = sourceSpecifier,
    targetFilePath = targetPath('/repo/package-a/index.js')
): ExternalDependency {
    return {
        name,

        references: [ { targetFilePath, sourceSpecifier, emittedSpecifier } ]
    };
}

function orderedDependency(): ExternalDependency {
    return {
        name: 'ordered',

        references: [
            { targetFilePath: 'package-a/z.js', sourceSpecifier: 'ordered/z', emittedSpecifier: 'ordered/z' },
            { targetFilePath: 'package-a/z.js', sourceSpecifier: 'ordered/a', emittedSpecifier: 'ordered/0' },
            { targetFilePath: 'package-a/z.js', sourceSpecifier: 'ordered/0', emittedSpecifier: 'ordered/0' },
            { targetFilePath: 'package-a/a.js', sourceSpecifier: 'ordered/b', emittedSpecifier: 'ordered/z' },
            { targetFilePath: 'package-a/a.js', sourceSpecifier: 'ordered/a', emittedSpecifier: 'ordered/z' },
            { targetFilePath: 'package-a/a.js', sourceSpecifier: 'ordered/a', emittedSpecifier: 'ordered/a' }
        ]
    };
}

function linkedBundle(name: string): LinkedBundle {
    return bindFixtureRoots({
        name,
        contents: [],
        roots: {
            main: {
                javaScript: {
                    content: '',
                    isExecutable: false,
                    inputFilePath: `/repo/${name}/index.js`,
                    targetFilePath: 'index.js'
                }
            }
        },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' },
        linkedBundleDependencies: name === 'package-a'
            ? new Map([
                [ 'package-b', dependency('package-b', './package-b.js', 'package-b') ],
                [ 'package-c', dependency('package-c', './package-c.js', 'package-c') ],
                [ 'shared', dependency('shared', './shared.js', 'shared') ]
            ])
            : new Map(),
        substitutedInputFilePathsByPackageName: new Map(),
        sourceMapTransformsByTargetPath: new Map(),
        externalDependencies: name === 'package-a'
            ? new Map([
                [ 'aliased', dependency('aliased') ],
                [ 'ordered', orderedDependency() ],
                [ 'path-tiebreak', {
                    name: 'path-tiebreak',

                    references: [
                        { targetFilePath: 'package-a/z.js', sourceSpecifier: 'same', emittedSpecifier: 'a' },
                        { targetFilePath: 'package-a/a.js', sourceSpecifier: 'same', emittedSpecifier: 'z' }
                    ]
                } ],
                [ 'peer-lib', dependency('peer-lib') ],
                [ 'react', dependency('react', 'react/jsx-runtime') ],
                [ 'shared', dependency('shared', 'shared', 'shared', 'package-a/shared.js') ],
                [ 'tarball', dependency('tarball') ],
                [ 'missing', dependency('missing') ]
            ])
            : new Map()
    });
}

async function unexpectedPackageProcessorCall(): Promise<never> {
    throw new Error('unexpected package processor call');
}

function packageProcessor(): PackageProcessor {
    return {
        async resolveAndLink(options) {
            return linkedBundle(options.name);
        },
        async resolveAndLinkWithPromotedDeclarationCompanions(options) {
            return linkedBundle(options.name);
        },
        build: unexpectedPackageProcessorCall,
        buildAndPublish: unexpectedPackageProcessorCall,
        publishPreparedPackage: unexpectedPackageProcessorCall,
        tryBuildAndPublish: unexpectedPackageProcessorCall
    };
}

function failingPackageProcessor(failure: Error): PackageProcessor {
    return {
        async resolveAndLink() {
            throw failure;
        },
        async resolveAndLinkWithPromotedDeclarationCompanions() {
            throw failure;
        },
        build: unexpectedPackageProcessorCall,
        buildAndPublish: unexpectedPackageProcessorCall,
        publishPreparedPackage: unexpectedPackageProcessorCall,
        tryBuildAndPublish: unexpectedPackageProcessorCall
    };
}

const deadCodeEliminator: DeadCodeEliminator = {
    eliminateEmptySchedule() {
        return [];
    },
    async eliminateGenerations(generations) {
        return mapDependencyGenerations(generations, function (input) {
            return { input, bundle: { ...input.bundle, sideEffectsField: undefined, contents: [] } };
        });
    }
};

function validatedConfiguration(): ValidConfigurationWithoutRegistryResult {
    const validation = validateConfigurationWithoutRegistry({
        commonPackageSettings: {
            sourcesFolder: '/repo',
            mainPackageManifest: {
                type: 'module',
                dependencies: {
                    aliased: 'npm:other-pkg@git+https://github.com/foo/bar#main',
                    ordered: '^2.0.0',
                    'path-tiebreak': '^4.0.0',
                    shared: '^3.0.0',
                    tarball: 'https://example.test/tarball.tgz',
                    react: 'workspace:*'
                },
                peerDependencies: { 'peer-lib': '^1.0.0' }
            },
            publishSettings: { access: 'public' }
        },
        packages: [
            { name: 'package-b', roots: { main: { javaScript: 'package-b/index.js' } } },
            { name: 'package-c', roots: { main: { javaScript: 'package-c/index.js' } } },
            {
                name: 'package-a',
                roots: { main: { javaScript: 'package-a/index.js' } },
                bundleDependencies: [ 'package-c' ],
                bundlePeerDependencies: [ 'package-b' ]
            }
        ]
    });
    if (validation.isErr) {
        throw new Error(validation.error.join('\n'));
    }
    return validation.value;
}

function validatedConfigurationWithoutManifestDependencies(): ValidConfigurationWithoutRegistryResult {
    const validation = validateConfigurationWithoutRegistry({
        commonPackageSettings: {
            sourcesFolder: '/repo',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' }
        },
        packages: [
            { name: 'package-b', roots: { main: { javaScript: 'package-b/index.js' } } },
            { name: 'package-c', roots: { main: { javaScript: 'package-c/index.js' } } },
            { name: 'package-a', roots: { main: { javaScript: 'package-a/index.js' } } }
        ]
    });
    if (validation.isErr) {
        throw new Error(validation.error.join('\n'));
    }
    return validation.value;
}

suite('packtory-package-dependencies', function () {
    test('inspectPackageDependencies reports final external and bundle dependency reasons', async function () {
        const broadcaster = createProgressBroadcaster();
        const inspectPackageDependencies = createInspectPackageDependenciesValidated({
            repositoryFolder: '/repo',
            progressBroadcaster: broadcaster,
            scheduler: createScheduler({ progressBroadcastProvider: broadcaster.provider }),
            packageProcessor: packageProcessor(),
            deadCodeEliminator
        });

        const result = await inspectPackageDependencies(validatedConfiguration(), 'package-a');

        if (result.isErr) {
            assert.fail('expected dependency inspection to succeed');
        }
        assert.deepStrictEqual(result.value.dependencies, [
            {
                name: 'aliased',
                origin: 'external',
                manifest: {
                    type: 'invalid-version',
                    group: 'dependencies',
                    version: 'npm:other-pkg@git+https://github.com/foo/bar#main',
                    message: 'Error: aliases only work for registry deps'
                },
                references: [
                    { sourcePath: 'package-a/index.js', sourceSpecifier: 'aliased', emittedSpecifier: 'aliased' }
                ]
            },
            {
                name: 'missing',
                origin: 'external',
                manifest: { type: 'missing-version' },
                references: [
                    { sourcePath: 'package-a/index.js', sourceSpecifier: 'missing', emittedSpecifier: 'missing' }
                ]
            },
            {
                name: 'ordered',
                origin: 'external',
                manifest: { type: 'emitted', group: 'dependencies', version: '^2.0.0' },
                references: [
                    { sourcePath: 'package-a/a.js', sourceSpecifier: 'ordered/a', emittedSpecifier: 'ordered/a' },
                    { sourcePath: 'package-a/a.js', sourceSpecifier: 'ordered/a', emittedSpecifier: 'ordered/z' },
                    { sourcePath: 'package-a/a.js', sourceSpecifier: 'ordered/b', emittedSpecifier: 'ordered/z' },
                    { sourcePath: 'package-a/z.js', sourceSpecifier: 'ordered/0', emittedSpecifier: 'ordered/0' },
                    { sourcePath: 'package-a/z.js', sourceSpecifier: 'ordered/a', emittedSpecifier: 'ordered/0' },
                    { sourcePath: 'package-a/z.js', sourceSpecifier: 'ordered/z', emittedSpecifier: 'ordered/z' }
                ]
            },
            {
                name: 'package-b',
                origin: 'bundle-peer',
                manifest: { type: 'emitted', group: 'peerDependencies', version: '0.0.0' },
                references: [
                    {
                        sourcePath: 'package-a/index.js',
                        sourceSpecifier: './package-b.js',
                        emittedSpecifier: 'package-b'
                    }
                ]
            },
            {
                name: 'package-c',
                origin: 'bundle',
                manifest: { type: 'emitted', group: 'dependencies', version: '0.0.0' },
                references: [
                    {
                        sourcePath: 'package-a/index.js',
                        sourceSpecifier: './package-c.js',
                        emittedSpecifier: 'package-c'
                    }
                ]
            },
            {
                name: 'path-tiebreak',
                origin: 'external',
                manifest: { type: 'emitted', group: 'dependencies', version: '^4.0.0' },
                references: [
                    { sourcePath: 'package-a/a.js', sourceSpecifier: 'same', emittedSpecifier: 'z' },
                    { sourcePath: 'package-a/z.js', sourceSpecifier: 'same', emittedSpecifier: 'a' }
                ]
            },
            {
                name: 'peer-lib',
                origin: 'external',
                manifest: { type: 'emitted', group: 'peerDependencies', version: '^1.0.0' },
                references: [
                    { sourcePath: 'package-a/index.js', sourceSpecifier: 'peer-lib', emittedSpecifier: 'peer-lib' }
                ]
            },
            {
                name: 'react',
                origin: 'external',
                manifest: {
                    type: 'invalid-version',
                    group: 'dependencies',
                    version: 'workspace:*',
                    message:
                        'workspace protocol is yarn/pnpm/bun-specific; resolved at install time by the workspace,' +
                        ' not valid in a published manifest'
                },
                references: [
                    {
                        sourcePath: 'package-a/index.js',
                        sourceSpecifier: 'react/jsx-runtime',
                        emittedSpecifier: 'react/jsx-runtime'
                    }
                ]
            },
            {
                name: 'shared',
                origin: 'bundle',
                manifest: { type: 'emitted', group: 'dependencies', version: '0.0.0' },
                references: [
                    { sourcePath: 'package-a/index.js', sourceSpecifier: './shared.js', emittedSpecifier: 'shared' }
                ]
            },
            {
                name: 'shared',
                origin: 'external',
                manifest: { type: 'emitted', group: 'dependencies', version: '^3.0.0' },
                references: [
                    { sourcePath: 'package-a/shared.js', sourceSpecifier: 'shared', emittedSpecifier: 'shared' }
                ]
            },
            {
                name: 'tarball',
                origin: 'external',
                manifest: {
                    type: 'invalid-version',
                    group: 'dependencies',
                    version: 'https://example.test/tarball.tgz',
                    message: 'Mutable remote dependency specifier is not allowed'
                },
                references: [
                    { sourcePath: 'package-a/index.js', sourceSpecifier: 'tarball', emittedSpecifier: 'tarball' }
                ]
            }
        ]);
    });

    test('inspectPackageDependencies reports partial failures', async function () {
        const broadcaster = createProgressBroadcaster();
        const failure = new Error('resolve failed');
        const partialInspector = createInspectPackageDependenciesValidated({
            repositoryFolder: '/repo',
            progressBroadcaster: broadcaster,
            scheduler: createScheduler({ progressBroadcastProvider: broadcaster.provider }),
            packageProcessor: failingPackageProcessor(failure),
            deadCodeEliminator
        });

        const partialResult = await partialInspector(validatedConfiguration(), 'package-a');

        if (partialResult.isOk) {
            assert.fail('expected dependency inspection to fail');
        }
        assert.deepStrictEqual(partialResult.error, {
            type: 'partial',
            error: {
                skipped: [ { packageName: 'package-a', reason: 'An earlier dependency generation failed' } ],
                succeeded: [],
                failures: [ failure, failure ]
            }
        });
    });

    test('inspectPackageDependencies reports package-not-found failures', async function () {
        const broadcaster = createProgressBroadcaster();
        const notFoundInspector = createInspectPackageDependenciesValidated({
            repositoryFolder: '/repo',
            progressBroadcaster: broadcaster,
            scheduler: createScheduler({ progressBroadcastProvider: broadcaster.provider }),
            packageProcessor: packageProcessor(),
            deadCodeEliminator
        });

        const missingResult = await notFoundInspector(validatedConfiguration(), 'missing');

        if (missingResult.isOk) {
            assert.fail('expected dependency inspection to fail');
        }
        assert.deepStrictEqual(missingResult.error, { type: 'package-not-found', packageName: 'missing' });
    });

    test('inspectPackageDependencies handles manifests without dependency fields', async function () {
        const broadcaster = createProgressBroadcaster();
        const inspectPackageDependencies = createInspectPackageDependenciesValidated({
            repositoryFolder: '/repo',
            progressBroadcaster: broadcaster,
            scheduler: createScheduler({ progressBroadcastProvider: broadcaster.provider }),
            packageProcessor: packageProcessor(),
            deadCodeEliminator
        });

        const result = await inspectPackageDependencies(
            validatedConfigurationWithoutManifestDependencies(),
            'package-a'
        );

        if (result.isErr) {
            assert.fail('expected dependency inspection to succeed');
        }
        assert.strictEqual(result.value.dependencies[0]?.manifest.type, 'missing-version');
    });
});
