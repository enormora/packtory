import assert from 'node:assert';
import { suite, test } from 'mocha';
import { prop } from 'remeda';
import { stub, fake, type SinonSpy } from 'sinon';
import { Maybe } from 'true-myth';
import { createProject } from '../test-libraries/typescript-project.ts';
import { assertDeepSubset } from '../test-libraries/deep-subset-assertion.ts';
import type { DependencyFiles } from './dependency-graph.ts';
import type { ModuleReference } from './module-reference.ts';
import { createDependencyScanner, type DependencyScanner, type DependencyScannerDependencies } from './scanner.ts';

const defaultMainPackageManifest = { type: 'module' } as const;
const project = createProject();

type AnalyzeProject = DependencyScannerDependencies['typescriptProjectAnalyzer']['analyzeProject'];
type LocateSourceMap = DependencyScannerDependencies['sourceMapFileLocator']['locate'];
type ProjectForScan = Awaited<ReturnType<AnalyzeProject>>;
type AnalyzeProjectSpy = SinonSpy<Parameters<AnalyzeProject>, ProjectForScan>;

type ProjectOverrides = {
    readonly includeEntryFiles?: ProjectForScan['includeEntryFiles'];
    readonly getReferencedModules?: SinonSpy;
    readonly getProject?: SinonSpy;
};

function createFakeAnalyzeProject(overrides: ProjectOverrides = {}): AnalyzeProjectSpy {
    const {
        includeEntryFiles = fake(),
        getReferencedModules = fake.returns([]),
        getProject = fake.returns(project)
    } = overrides;
    const analyzedProject: ProjectForScan = {
        includeEntryFiles,
        getReferencedModules,
        getProject
    };
    return fake.returns(analyzedProject);
}

type Overrides = {
    readonly locate?: LocateSourceMap;
    readonly analyzeProject?: AnalyzeProject;
};

function dependencyScannerFactory(overrides: Overrides = {}): DependencyScanner {
    const { analyzeProject = createFakeAnalyzeProject(), locate = fake.resolves(Maybe.nothing<string>()) } = overrides;
    const fakeDependencies: DependencyScannerDependencies = {
        sourceMapFileLocator: { locate },
        typescriptProjectAnalyzer: { analyzeProject }
    };

    return createDependencyScanner(fakeDependencies);
}

function localCode(filePath: string): ModuleReference {
    return { kind: 'local-code', filePath, sourceSpecifier: filePath, emittedSpecifier: filePath };
}

function localAsset(): ModuleReference {
    const filePath = '/dir/data.json';
    return {
        kind: 'local-asset',
        filePath,
        sourceSpecifier: filePath,
        emittedSpecifier: filePath
    };
}

function externalPackage(packageName: string): ModuleReference {
    return {
        kind: 'external-package',
        packageName,
        sourceSpecifier: packageName,
        emittedSpecifier: packageName
    };
}

function generatedManifest(): ModuleReference {
    const filePath = '/dir/package.json';
    return {
        kind: 'generated-manifest',
        filePath,
        sourceSpecifier: filePath,
        emittedSpecifier: filePath
    };
}

function localFileShapes(localFiles: DependencyFiles['localFiles']): readonly Record<string, unknown>[] {
    return localFiles.map(function ({ moduleReferences, ...localFile }) {
        return localFile;
    });
}

function expectedScannedFile(
    filePath: string,
    dependencies: readonly string[],
    fileProject: Readonly<typeof project> | undefined
): Record<string, unknown> {
    return { filePath, targetFilePath: filePath, directDependencies: new Set(dependencies), project: fileProject };
}

async function expectScanReturnsOnlyEntry(scanArguments: Parameters<DependencyScanner['scan']>): Promise<void> {
    const getReferencedModules = fake.returns([]);
    const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
    const dependencyScanner = dependencyScannerFactory({
        analyzeProject,
        locate: fake.resolves(Maybe.just('/dir/foo.map'))
    });

    const graph = await dependencyScanner.scan(...scanArguments);
    const result = graph.flatten('/dir/entry.js');

    assert.partialDeepStrictEqual(result, {
        localFiles: [ expectedScannedFile('/dir/entry.js', [], project) ],
        externalDependencies: new Map()
    });
}

async function scanWithSourceMapLocate(locate: SinonSpy): Promise<DependencyFiles> {
    const getReferencedModules = fake.returns([]);
    const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
    const dependencyScanner = dependencyScannerFactory({ analyzeProject, locate });

    const graph = await dependencyScanner.scan('/dir/entry.js', '/dir', {
        includeSourceMapFiles: true,
        mainPackageManifest: defaultMainPackageManifest
    }, prop('filePath'));
    return graph.flatten('/dir/entry.js');
}

async function scanWithReferencedModules(
    referencedModules: readonly ModuleReference[]
): Promise<DependencyFiles> {
    const getReferencedModules = fake.returns(referencedModules);
    const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
    const dependencyScanner = dependencyScannerFactory({ analyzeProject });

    const graph = await dependencyScanner.scan('/dir/entry.js', '/dir', {
        mainPackageManifest: defaultMainPackageManifest
    }, prop('filePath'));
    return graph.flatten('/dir/entry.js');
}

async function scanWithReferencedModuleStub(getReferencedModules: SinonSpy): Promise<DependencyFiles> {
    const dependencyScanner = dependencyScannerFactory({
        analyzeProject: createFakeAnalyzeProject({ getReferencedModules })
    });

    const graph = await dependencyScanner.scan('/dir/entry.js', '/dir', {
        mainPackageManifest: defaultMainPackageManifest
    }, prop('filePath'));

    return graph.flatten('/dir/entry.js');
}

async function expectExternalDependencies(
    referencedModules: readonly ModuleReference[],
    expectedDependencies: DependencyFiles['externalDependencies']
): Promise<void> {
    const result = await scanWithReferencedModules(referencedModules);

    assert.deepStrictEqual(result.externalDependencies, expectedDependencies);
}

suite('scanner', function () {
    suite('project analysis', function () {
        test('analyzes the given entryPoint file in the given folder as a typescript project', async function () {
            const analyzeProject = createFakeAnalyzeProject();
            const dependencyScanner = dependencyScannerFactory({ analyzeProject });

            await dependencyScanner.scan(
                '/foo/bar.js',
                '/foo',
                { mainPackageManifest: defaultMainPackageManifest },
                prop('filePath')
            );

            assertDeepSubset(analyzeProject, {
                callCount: 1,
                firstCall: {
                    arguments: [
                        '/foo',
                        { resolveDeclarationFiles: false, mainPackageManifest: defaultMainPackageManifest }
                    ]
                }
            });
        });

        test('adds the entry file to the analyzed project', async function () {
            const includedFiles: string[] = [];
            const dependencyScanner = dependencyScannerFactory({
                analyzeProject: createFakeAnalyzeProject({
                    includeEntryFiles(filePaths) {
                        includedFiles.push(...filePaths);
                    }
                })
            });

            await dependencyScanner.scan(
                '/foo/bar.js',
                '/foo',
                { mainPackageManifest: defaultMainPackageManifest },
                prop('filePath')
            );

            assert.deepStrictEqual(includedFiles, [ '/foo/bar.js' ]);
        });

        test('passes the resolveDeclarationFiles option to the project analyzer', async function () {
            const analyzeProject = createFakeAnalyzeProject();
            const dependencyScanner = dependencyScannerFactory({ analyzeProject });

            await dependencyScanner.scan('/foo/bar.js', '/foo', {
                resolveDeclarationFiles: true,
                mainPackageManifest: defaultMainPackageManifest
            }, prop('filePath'));

            assertDeepSubset(analyzeProject, {
                callCount: 1,
                firstCall: {
                    arguments: [
                        '/foo',
                        { resolveDeclarationFiles: true, mainPackageManifest: defaultMainPackageManifest }
                    ]
                }
            });
        });

        test('scans the dependencies of the given entryPoint file', async function () {
            const getReferencedModules = fake.returns([]);
            const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
            const dependencyScanner = dependencyScannerFactory({ analyzeProject });

            await dependencyScanner.scan(
                '/foo/bar.js',
                '/foo',
                { mainPackageManifest: defaultMainPackageManifest },
                prop('filePath')
            );

            assertDeepSubset(getReferencedModules, {
                callCount: 1,
                firstCall: {
                    arguments: [ '/foo/bar.js' ]
                }
            });
        });

        test('scanEntries() reuses one analyzed project for all entry points', async function () {
            const getReferencedModules = fake.returns([]);
            const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
            const dependencyScanner = dependencyScannerFactory({ analyzeProject });

            await dependencyScanner.scanEntries([ '/foo/first.js', '/foo/second.js' ], '/foo', {
                mainPackageManifest: defaultMainPackageManifest
            }, prop('filePath'));

            assert.strictEqual(analyzeProject.callCount, 1);
            assert.deepStrictEqual(
                getReferencedModules.getCalls().map(function (call) {
                    return String(call.firstArg);
                }),
                [ '/foo/first.js', '/foo/second.js' ]
            );
        });

        test('scanEntries() skips entry points that were already found through another entry point', async function () {
            const getReferencedModules = stub()
                .onFirstCall()
                .returns([ localCode('/foo/second.js') ])
                .onSecondCall()
                .returns([]);
            const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
            const dependencyScanner = dependencyScannerFactory({ analyzeProject });

            await dependencyScanner.scanEntries([ '/foo/first.js', '/foo/second.js' ], '/foo', {
                mainPackageManifest: defaultMainPackageManifest
            }, prop('filePath'));

            assert.deepStrictEqual(
                getReferencedModules.getCalls().map(function (call) {
                    return String(call.firstArg);
                }),
                [ '/foo/first.js', '/foo/second.js' ]
            );
        });
    });

    suite('source maps', function () {
        test('returns no dependencies if the given file doesn’t have any dependencies', async function () {
            await expectScanReturnsOnlyEntry([ '/dir/entry.js', '/dir', {
                mainPackageManifest: defaultMainPackageManifest
            }, prop('filePath') ]);
        });

        test('doesn’t try to locate source map files by default', async function () {
            const locate = fake.resolves(Maybe.nothing());
            const dependencyScanner = dependencyScannerFactory({ locate });

            await dependencyScanner.scan(
                '/dir/entry.js',
                '/dir',
                { mainPackageManifest: defaultMainPackageManifest },
                prop('filePath')
            );

            assert.strictEqual(locate.callCount, 0);
        });

        test('tries to locate source map files only for code files when includeSourceMapFiles is true', async function () {
            const locate = fake.resolves(Maybe.nothing());
            const getReferencedModules = stub()
                .onFirstCall()
                .returns([ localCode('/dir/foo.js') ])
                .onSecondCall()
                .returns([ localAsset(), generatedManifest() ])
                .onThirdCall()
                .returns([]);
            const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
            const dependencyScanner = dependencyScannerFactory({ analyzeProject, locate });

            await dependencyScanner.scan('/dir/entry.js', '/dir', {
                includeSourceMapFiles: true,
                mainPackageManifest: defaultMainPackageManifest
            }, prop('filePath'));

            assertDeepSubset(locate, {
                callCount: 2,
                firstCall: {
                    arguments: [ '/dir/entry.js', '/dir' ]
                },
                secondCall: {
                    arguments: [ '/dir/foo.js', '/dir' ]
                }
            });
        });

        test('returns no additional dependencies for source maps if they don’t exist', async function () {
            const locate = fake.resolves(Maybe.nothing());
            const result = await scanWithSourceMapLocate(locate);

            assert.strictEqual(locate.callCount, 1);
            assert.partialDeepStrictEqual(result, {
                localFiles: [ expectedScannedFile('/dir/entry.js', [], project) ],
                externalDependencies: new Map()
            });
        });

        test('returns additional dependencies for source maps if they exist', async function () {
            const result = await scanWithSourceMapLocate(fake.resolves(Maybe.just('/dir/foo.map')));

            assert.partialDeepStrictEqual(result, {
                localFiles: [
                    expectedScannedFile('/dir/foo.map', [], project),
                    expectedScannedFile('/dir/entry.js', [ '/dir/foo.map' ], project)
                ],
                externalDependencies: new Map()
            });
        });
    });

    suite('dependency results', function () {
        test('returns the local dependency files', async function () {
            const getReferencedModules = fake.returns([ localCode('/dir/foo.js'), localCode('/dir/bar.js') ]);
            const analyzeProject = createFakeAnalyzeProject({ getReferencedModules });
            const dependencyScanner = dependencyScannerFactory({ analyzeProject });

            const graph = await dependencyScanner.scan('/dir/entry.js', '/dir', {
                mainPackageManifest: defaultMainPackageManifest
            }, prop('filePath'));
            const result = graph.flatten('/dir/entry.js');

            assert.deepStrictEqual(localFileShapes(result.localFiles), [
                expectedScannedFile('/dir/entry.js', [ '/dir/foo.js', '/dir/bar.js' ], project),
                expectedScannedFile('/dir/foo.js', [ '/dir/foo.js', '/dir/bar.js' ], project),
                expectedScannedFile('/dir/bar.js', [ '/dir/foo.js', '/dir/bar.js' ], project)
            ]);
        });

        test('returns the local dependency files found in subsequent dependencies', async function () {
            const getReferencedModules = stub()
                .onFirstCall()
                .returns([ localCode('/dir/foo.js'), localCode('/dir/bar.js') ])
                .onSecondCall()
                .returns([])
                .onThirdCall()
                .returns([ localCode('/dir/baz.js') ])
                .onCall(3)
                .returns([]);
            const dependencyScanner = dependencyScannerFactory({
                analyzeProject: createFakeAnalyzeProject({ getReferencedModules })
            });

            const graph = await dependencyScanner.scan('/dir/entry.js', '/dir', {
                mainPackageManifest: defaultMainPackageManifest
            }, prop('filePath'));
            const result = graph.flatten('/dir/entry.js');

            assertDeepSubset(getReferencedModules, {
                callCount: 4,
                firstCall: {
                    arguments: [ '/dir/entry.js' ]
                },
                secondCall: {
                    arguments: [ '/dir/foo.js' ]
                },
                thirdCall: {
                    arguments: [ '/dir/bar.js' ]
                }
            });
            assert.deepStrictEqual(getReferencedModules.getCall(3).args, [ '/dir/baz.js' ]);
            assert.deepStrictEqual(localFileShapes(result.localFiles), [
                expectedScannedFile('/dir/entry.js', [ '/dir/foo.js', '/dir/bar.js' ], project),
                expectedScannedFile('/dir/foo.js', [], project),
                expectedScannedFile('/dir/bar.js', [ '/dir/baz.js' ], project),
                expectedScannedFile('/dir/baz.js', [], project)
            ]);
        });

        suite('external dependencies', function () {
            test('doesn’t include any package imports in localFiles', async function () {
                const result = await scanWithReferencedModules([
                    localCode('/dir/foo.js'),
                    externalPackage('any-module')
                ]);

                assert.deepStrictEqual(localFileShapes(result.localFiles), [
                    expectedScannedFile('/dir/entry.js', [ '/dir/foo.js' ], project),
                    expectedScannedFile('/dir/foo.js', [ '/dir/foo.js' ], project)
                ]);
            });

            test('returns all detected package dependencies', async function () {
                await expectExternalDependencies(
                    [ externalPackage('any-module') ],
                    new Map([ [ 'any-module', {
                        name: 'any-module',

                        references: [
                            {
                                targetFilePath: '/dir/entry.js',
                                sourceSpecifier: 'any-module',
                                emittedSpecifier: 'any-module'
                            }
                        ]
                    } ] ])
                );
            });

            test('returns the scoped package name for scoped package dependencies', async function () {
                await expectExternalDependencies(
                    [ externalPackage('@scope/any-module') ],
                    new Map([ [ '@scope/any-module', {
                        name: '@scope/any-module',

                        references: [
                            {
                                targetFilePath: '/dir/entry.js',
                                sourceSpecifier: '@scope/any-module',
                                emittedSpecifier: '@scope/any-module'
                            }
                        ]
                    } ] ])
                );
            });

            test('returns only package dependencies from mixed local and package references', async function () {
                const getReferencedModules = stub()
                    .onFirstCall()
                    .returns([
                        localCode('/dir/foo.js'),
                        localAsset(),
                        generatedManifest(),
                        externalPackage('any-module')
                    ])
                    .onSecondCall()
                    .returns([]);
                const result = await scanWithReferencedModuleStub(getReferencedModules);

                assert.deepStrictEqual(
                    result.externalDependencies,
                    new Map([ [ 'any-module', {
                        name: 'any-module',

                        references: [
                            {
                                targetFilePath: '/dir/entry.js',
                                sourceSpecifier: 'any-module',
                                emittedSpecifier: 'any-module'
                            }
                        ]
                    } ] ])
                );
            });
        });

        suite('local dependency variants', function () {
            test('doesn’t include the same local dependency twice', async function () {
                const result = await scanWithReferencedModules([ localCode('/dir/foo.js'), localCode('/dir/foo.js') ]);

                assert.deepStrictEqual(localFileShapes(result.localFiles), [
                    expectedScannedFile('/dir/entry.js', [ '/dir/foo.js' ], project),
                    expectedScannedFile('/dir/foo.js', [ '/dir/foo.js' ], project)
                ]);
            });

            test('returns local asset files without a project', async function () {
                const result = await scanWithReferencedModules([ localAsset() ]);

                assert.deepStrictEqual(localFileShapes(result.localFiles), [
                    expectedScannedFile('/dir/entry.js', [ '/dir/data.json' ], project),
                    expectedScannedFile('/dir/data.json', [], undefined)
                ]);
            });

            test('returns generated manifest files with the generated-manifest marker', async function () {
                const result = await scanWithReferencedModules([ generatedManifest() ]);

                assert.deepStrictEqual(localFileShapes(result.localFiles), [
                    expectedScannedFile('/dir/entry.js', [ 'package.json' ], project),
                    {
                        directDependencies: new Set(),
                        filePath: '/dir/package.json',
                        targetFilePath: 'package.json',
                        isGeneratedManifest: true
                    }
                ]);
            });

            test('doesn’t scan nested references for assets or generated manifests', async function () {
                const getReferencedModules = stub()
                    .onFirstCall()
                    .returns([ localAsset(), generatedManifest() ]);
                const result = await scanWithReferencedModuleStub(getReferencedModules);

                assert.strictEqual(getReferencedModules.callCount, 1);
                assert.deepStrictEqual(localFileShapes(result.localFiles), [
                    expectedScannedFile('/dir/entry.js', [ '/dir/data.json', 'package.json' ], project),
                    expectedScannedFile('/dir/data.json', [], undefined),
                    {
                        directDependencies: new Set(),
                        filePath: '/dir/package.json',
                        targetFilePath: 'package.json',
                        isGeneratedManifest: true
                    }
                ]);
            });
        });
    });
});
