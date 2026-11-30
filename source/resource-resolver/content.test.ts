import assert from 'node:assert';
import { suite, test } from 'mocha';
import { Maybe } from 'true-myth';
import { createDependencyGraph, type DependencyGraph } from '../dependency-scanner/dependency-graph.ts';
import { moduleReferenceKind } from '../dependency-scanner/source-file-references.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import { combineAllBundleFiles, createBundleFileLocations } from './content.ts';

const project = createProject();

function assertDefined<T>(value: T | undefined): asserts value is T {
    if (value === undefined) {
        assert.fail('expected value to be defined');
    }
}

function registerLocalFileTests(): void {
    test('combines all bundle files correctly', function () {
        const result = combineAllBundleFiles('/foo', [], []);
        assert.deepStrictEqual(result, []);
    });

    test('preserves the scanned target paths for local files and their dependencies', function () {
        const result = combineAllBundleFiles(
            '/source',
            [
                {
                    filePath: '/source/nested/index.js',
                    targetFilePath: 'nested/index.js',
                    directDependencies: new Set([ 'nested/internal.js' ]),
                    moduleReferences: [],
                    project
                },
                {
                    filePath: '/source/nested/internal.js',
                    targetFilePath: 'nested/internal.js',
                    directDependencies: new Set(),
                    moduleReferences: [],
                    project
                }
            ],
            []
        );

        assert.deepStrictEqual(result, [
            {
                inputFilePath: '/source/nested/index.js',
                targetFilePath: 'nested/index.js',
                directDependencies: new Set([ 'nested/internal.js' ]),
                moduleReferences: [],
                project,
                isExplicitlyIncluded: false
            },
            {
                inputFilePath: '/source/nested/internal.js',
                targetFilePath: 'nested/internal.js',
                directDependencies: new Set(),
                moduleReferences: [],
                project,
                isExplicitlyIncluded: false
            }
        ]);
    });
}

function graphWithModuleReferences(): DependencyGraph {
    const graph = createDependencyGraph(createBundleFileLocations('/source').targetFor);
    const entry = graph.addDependency('/source/index.js', {
        sourceMapFilePath: Maybe.nothing(),
        project: {
            getProject() {
                return project;
            }
        }
    });
    const live = graph.addDependency('/source/live.js', { sourceMapFilePath: Maybe.nothing() });
    const data = graph.addDependency('/source/data.json', { sourceMapFilePath: Maybe.nothing() });
    const manifest = graph.addGeneratedManifest('/package.json');
    entry.addLocalModuleReference({
                            kind: moduleReferenceKind.localCode,
                            sourceSpecifier: './live',
                            emittedSpecifier: './live.js'
    }, live);
    entry.addLocalModuleReference({
                            kind: moduleReferenceKind.localAsset,
                            sourceSpecifier: './data.json',
                            emittedSpecifier: './data.json'
    }, data);
    entry.addLocalModuleReference({
                            kind: moduleReferenceKind.generatedManifest,
                            sourceSpecifier: './package.json',
                            emittedSpecifier: './package.json'
    }, manifest);
    entry.addExternalModuleReference({
                            kind: moduleReferenceKind.externalPackage,
                            packageName: 'dep',
                            sourceSpecifier: 'dep/source',
                            emittedSpecifier: 'dep'
    });
    return graph;
}

function registerModuleReferenceTests(): void {
    test('rewrites scanner module references to artifact target paths', function () {
        const graph = graphWithModuleReferences();
        const scanned = graph.flatten('/source/index.js');
        const result = combineAllBundleFiles('/source', scanned.localFiles, []);

        const [ indexResource ] = result;
        assertDefined(indexResource);
        assert.deepStrictEqual(
            {
                directDependencies: indexResource.directDependencies,
                moduleReferences: indexResource.moduleReferences
            },
            {
                directDependencies: new Set([ 'live.js', 'data.json', 'package.json' ]),
                moduleReferences: [
                    {
                        type: 'local-code',
                        targetFilePath: 'live.js',
                        sourceSpecifier: './live',
                        emittedSpecifier: './live.js'
                    },
                    {
                        type: 'local-asset',
                        targetFilePath: 'data.json',
                        sourceSpecifier: './data.json',
                        emittedSpecifier: './data.json'
                    },
                    {
                        type: 'generated-manifest',
                        targetFilePath: 'package.json',
                        sourceSpecifier: './package.json',
                        emittedSpecifier: './package.json'
                    },
                    {
                        type: 'external-package',
                        packageName: 'dep',
                        sourceSpecifier: 'dep/source',
                        emittedSpecifier: 'dep'
                    }
                ]
            }
        );
    });
}

function registerLocalValidationTests(): void {
    test('rejects local dependency paths outside sourcesFolder', function () {
        assert.throws(
            function () {
                createBundleFileLocations('/source').targetFor({ filePath: '/secret.js' });
            },
            {
                message: 'Local file "/secret.js" must resolve to a valid bundle target inside "/source"'
            }
        );
    });

    test('rejects local dependency paths that resolve to sourcesFolder itself', function () {
        assert.throws(
            function () {
                createBundleFileLocations('/source').targetFor({ filePath: '/source' });
            },
            {
                message: 'Local file "/source" must resolve to a valid bundle target inside "/source"'
            }
        );
    });

    test('pins generated manifest resources to package.json at package root', function () {
        const result = combineAllBundleFiles(
            '/source',
            [
                {
                    filePath: '/package.json',
                    targetFilePath: 'package.json',
                    directDependencies: new Set<never>(),
                    moduleReferences: [],
                    isGeneratedManifest: true
                }
            ],
            []
        );

        assert.deepStrictEqual(result, [
            {
                inputFilePath: '/package.json',
                targetFilePath: 'package.json',
                directDependencies: new Set(),
                moduleReferences: [],
                isExplicitlyIncluded: false,
                isGeneratedManifest: true
            }
        ]);
    });

    test('normalizes object-form additional files and marks them as explicitly included', function () {
        const result = combineAllBundleFiles(
            '/source',
            [],
            [
                { inputFilePath: 'assets/readme.md', targetFilePath: 'readme.md' },
                { inputFilePath: '/absolute/license.txt', targetFilePath: 'license.txt' }
            ]
        );

        assert.deepStrictEqual(result, [
            {
                inputFilePath: '/source/assets/readme.md',
                targetFilePath: 'readme.md',
                directDependencies: new Set(),
                moduleReferences: [],
                isExplicitlyIncluded: true
            },
            {
                inputFilePath: '/absolute/license.txt',
                targetFilePath: 'license.txt',
                directDependencies: new Set(),
                moduleReferences: [],
                isExplicitlyIncluded: true
            }
        ]);
    });

    test('marks string-form additional files as explicitly included', function () {
        const result = combineAllBundleFiles('/source', [], [ 'readme.md' ]);

        assert.deepStrictEqual(result, [
            {
                inputFilePath: '/source/readme.md',
                targetFilePath: 'readme.md',
                directDependencies: new Set(),
                moduleReferences: [],
                isExplicitlyIncluded: true
            }
        ]);
    });

    test('throws when an object-form additional file uses an absolute target path', function () {
        try {
            combineAllBundleFiles(
                '/source',
                [],
                [ {
                    inputFilePath: 'file.txt',
                    targetFilePath: '/absolute/file.txt'
                } ]
            );
            assert.fail('Expected combineAllBundleFiles() should fail but it did not');
        } catch (error: unknown) {
            assert.strictEqual((error as Error).message, 'The targetFilePath must be relative');
        }
    });

    test('throws when an object-form additional file targets the generated package manifest', function () {
        try {
            combineAllBundleFiles(
                '/source',
                [],
                [ { inputFilePath: 'manifest-template.json', targetFilePath: 'package.json' } ]
            );
            assert.fail('Expected combineAllBundleFiles() should fail but it did not');
        } catch (error: unknown) {
            assert.strictEqual(
                (error as Error).message,
                'additionalFiles must not target generated package manifest "package.json".'
            );
        }
    });
}

function registerLocalManifestValidationTests(): void {
    test('rejects non-generated local files that target the generated package manifest', function () {
        assert.throws(
            function () {
                createBundleFileLocations('/source').targetFor({ filePath: '/source/package.json' });
            },
            {
                message: 'Local file "/source/package.json" must resolve to a valid bundle target inside "/source"'
            }
        );
    });

    test('keeps nested package.json local files as package content', function () {
        const result = combineAllBundleFiles(
            '/source',
            [
                {
                    filePath: '/source/fixtures/package.json',
                    targetFilePath: 'fixtures/package.json',
                    directDependencies: new Set(),
                    moduleReferences: []
                }
            ],
            []
        );

        assert.deepStrictEqual(result, [
            {
                inputFilePath: '/source/fixtures/package.json',
                targetFilePath: 'fixtures/package.json',
                directDependencies: new Set(),
                moduleReferences: [],
                isExplicitlyIncluded: false
            }
        ]);
    });
}

const additionalCodeFileErrorMessage = [
    'additionalFiles must not include code files; received "lib/template.ts".',
    'Code that should ship in the bundle must be reachable from a root so',
    'dependency, side-effect and dead-code analyses can run on it.',
    'If you intend to ship code as a static asset (e.g. a template),',
    'use a non-code extension like .txt.'
]
    .join(' ');

function registerAdditionalFileValidationTests(): void {
    test('throws when a string-form additional file points at a code file', function () {
        try {
            combineAllBundleFiles('/source', [], [ 'lib/template.ts' ]);
            assert.fail('Expected combineAllBundleFiles() should fail but it did not');
        } catch (error: unknown) {
            assert.strictEqual((error as Error).message, additionalCodeFileErrorMessage);
        }
    });

    test('throws when an object-form additional file targets a code file', function () {
        try {
            combineAllBundleFiles(
                '/source',
                [],
                [ { inputFilePath: 'assets/template.txt', targetFilePath: 'lib/template.ts' } ]
            );
            assert.fail('Expected combineAllBundleFiles() should fail but it did not');
        } catch (error: unknown) {
            assert.strictEqual((error as Error).message, additionalCodeFileErrorMessage);
        }
    });

    test('accepts an additional file whose target path retains a code-shaped source via a non-code extension', function () {
        const result = combineAllBundleFiles(
            '/source',
            [],
            [ { inputFilePath: 'fixtures/template.ts', targetFilePath: 'fixtures/template.ts.txt' } ]
        );
        assert.deepStrictEqual(result, [
            {
                inputFilePath: '/source/fixtures/template.ts',
                targetFilePath: 'fixtures/template.ts.txt',
                directDependencies: new Set(),
                moduleReferences: [],
                isExplicitlyIncluded: true
            }
        ]);
    });
}

suite('content', function () {
    registerLocalFileTests();
    registerModuleReferenceTests();
    registerLocalValidationTests();
    registerLocalManifestValidationTests();
    registerAdditionalFileValidationTests();
});
