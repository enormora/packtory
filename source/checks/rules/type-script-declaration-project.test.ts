import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import {
    InMemoryFileSystemHost,
    ModuleKind,
    ModuleResolutionKind,
    ScriptKind,
    ScriptTarget,
    type ProjectOptions
} from 'ts-morph';
import { assertDeepSubset } from '../../test-libraries/deep-subset-assertion.ts';
import {
    createDeclarationProjectFactory,
    createJavaScriptProjectFactory,
    type DeclarationProject,
    type DeclarationProjectDependencies,
    type PackageFile,
    type ResolutionPackageFiles
} from './type-script-declaration-project.ts';

type DeclarationCompiler = ReturnType<DeclarationProjectDependencies['createProject']>;
type DeclarationSourceFile = ReturnType<DeclarationCompiler['getSourceFileOrThrow']>;

type FakeModuleSpecifier<T extends string | undefined> = {
    readonly getModuleSpecifierValue: () => T;
};

function moduleSpecifier<T extends string | undefined>(value: T): FakeModuleSpecifier<T> {
    return { getModuleSpecifierValue: fake.returns(value) };
}

type FakeSourceFileOverrides = {
    readonly imports?: readonly FakeModuleSpecifier<string>[];
    readonly exports?: readonly FakeModuleSpecifier<string | undefined>[];
};

function createFakeSourceFile(overrides: FakeSourceFileOverrides = {}): DeclarationSourceFile {
    const {
        imports = [],
        exports = []
    } = overrides;
    return {
        getImportDeclarations: fake.returns(imports),
        getExportDeclarations: fake.returns(exports)
    };
}

type FakeProjectOverrides = Partial<DeclarationCompiler>;

type ProjectFixture = {
    readonly createProject: DeclarationProjectDependencies['createProject'];
    readonly createProjectCalls: SinonSpy<readonly [Readonly<ProjectOptions>], undefined>;
    readonly fileSystemHost: InMemoryFileSystemHost;
};

function createProjectFixture(overrides: FakeProjectOverrides = {}): ProjectFixture {
    const {
        getSourceFileOrThrow = fake.returns(createFakeSourceFile()),
        getPreEmitDiagnostics = fake.returns([]),
        createSourceFile = fake()
    } = overrides;
    const createProjectCalls = fake<readonly [Readonly<ProjectOptions>], undefined>();
    return {
        createProject(options) {
            createProjectCalls(options);
            return { createSourceFile, getPreEmitDiagnostics, getSourceFileOrThrow };
        },
        createProjectCalls,
        fileSystemHost: new InMemoryFileSystemHost()
    };
}

function declarationProjectsFor(
    project: ProjectFixture,
    packageFiles: readonly PackageFile[] = [],
    resolutionPackages: readonly ResolutionPackageFiles[] = []
): readonly DeclarationProject[] {
    return createDeclarationProjectFactory({
        createProject: project.createProject,
        fileSystemHost: project.fileSystemHost,
        packageResolutionBaseFolder: '/workspace'
    })('package', packageFiles, resolutionPackages);
}

function firstProject(projects: readonly DeclarationProject[]): DeclarationProject {
    const [ project ] = projects;
    if (project === undefined) {
        assert.fail('expected at least one declaration project');
    }
    return project;
}

const commonCompilerOptions = {
    noEmit: true,
    skipLibCheck: false,
    strict: true,
    target: ScriptTarget.ESNext
};

const consumerEntrypointFilePath =
    '/workspace/.packtory-type-integrity/node_modules/package/.packtory-consumer-entrypoints.ts';
const javaScriptImportFilePath =
    '/workspace/.packtory-type-integrity/node_modules/package/.packtory-javascript-imports.ts';

function createdSourceFiles(createSourceFile: SinonSpy, expectedFilePath: string): readonly unknown[][] {
    return createSourceFile.args.filter(function ([ filePath ]) {
        return filePath === expectedFilePath;
    });
}

function assertConsumerSources(
    createSourceFile: SinonSpy,
    consumerFilePath: string,
    sources: readonly string[]
): void {
    assert.deepStrictEqual(
        createdSourceFiles(createSourceFile, consumerFilePath),
        sources.flatMap(function (source) {
            return [
                [ consumerFilePath, source, undefined ],
                [ consumerFilePath, source, undefined ]
            ];
        })
    );
}

suite('type-script-declaration-project', function () {
    test('checks emitted JavaScript with Node resolution and non-strict inference', function () {
        const fixture = createProjectFixture();
        const projects = createJavaScriptProjectFactory({
            createProject: fixture.createProject,
            fileSystemHost: fixture.fileSystemHost,
            packageResolutionBaseFolder: '/workspace'
        })('package', [], []);

        assert.strictEqual(firstProject(projects).modeLabel, 'JavaScript');
        assert.deepStrictEqual(fixture.createProjectCalls.firstCall.args[0].compilerOptions, {
            module: ModuleKind.NodeNext,
            moduleResolution: ModuleResolutionKind.NodeNext,
            noEmit: true,
            resolveJsonModule: true,
            skipLibCheck: false,
            strict: false,
            allowJs: true,
            checkJs: true,
            target: ScriptTarget.ESNext
        });
    });

    test('creates one project per checked compiler mode', function () {
        const TypeScriptMorphProject = createProjectFixture();

        const projects = declarationProjectsFor(TypeScriptMorphProject);

        assert.deepStrictEqual(
            projects.map(function (project) {
                return project.modeLabel;
            }),
            [ 'node16-esm', 'bundler' ]
        );
        assert.strictEqual(TypeScriptMorphProject.createProjectCalls.callCount, 2);
        assert.strictEqual(
            TypeScriptMorphProject.createProjectCalls.firstCall.args[0].fileSystem,
            TypeScriptMorphProject.fileSystemHost
        );
        assert.strictEqual(
            TypeScriptMorphProject.createProjectCalls.secondCall.args[0].fileSystem,
            TypeScriptMorphProject.fileSystemHost
        );
        assertDeepSubset(TypeScriptMorphProject.createProjectCalls, {
            firstCall: {
                arguments: [
                    {
                        fileSystem: {},
                        skipAddingFilesFromTsConfig: true,
                        compilerOptions: {
                            module: ModuleKind.Node16,
                            moduleResolution: ModuleResolutionKind.Node16,
                            resolveJsonModule: true,
                            ...commonCompilerOptions
                        }
                    }
                ]
            },
            secondCall: {
                arguments: [
                    {
                        fileSystem: {},
                        skipAddingFilesFromTsConfig: true,
                        compilerOptions: {
                            module: ModuleKind.ESNext,
                            moduleResolution: ModuleResolutionKind.Bundler,
                            resolveJsonModule: true,
                            ...commonCompilerOptions
                        }
                    }
                ]
            }
        });
    });

    test('adds every package file below the installed package folder', function () {
        const createSourceFile = fake();
        const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

        declarationProjectsFor(TypeScriptMorphProject, [
            { filePath: 'package.json', content: '{}' },
            { filePath: 'nested/index.d.ts', content: 'export declare const value: number;' }
        ]);

        assert.deepStrictEqual(createSourceFile.args, [
            [
                '/workspace/.packtory-type-integrity/node_modules/package/package.json',
                '{}',
                { scriptKind: ScriptKind.JSON }
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/package/nested/index.d.ts',
                'export declare const value: number;',
                undefined
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/package/package.json',
                '{}',
                { scriptKind: ScriptKind.JSON }
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/package/nested/index.d.ts',
                'export declare const value: number;',
                undefined
            ]
        ]);
    });

    test('adds resolution package files below their installed package folders', function () {
        const createSourceFile = fake();
        const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

        declarationProjectsFor(
            TypeScriptMorphProject,
            [ { filePath: 'package.json', content: '{"name":"package"}' } ],
            [
                {
                    packageName: '@scope/dependency',
                    packageFiles: [
                        { filePath: 'package.json', content: '{"name":"@scope/dependency"}' },
                        { filePath: 'lib/index.d.ts', content: 'export type Dependency = string;' }
                    ]
                }
            ]
        );

        assert.deepStrictEqual(createSourceFile.args, [
            [
                '/workspace/.packtory-type-integrity/node_modules/package/package.json',
                '{"name":"package"}',
                { scriptKind: ScriptKind.JSON }
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/@scope/dependency/package.json',
                '{"name":"@scope/dependency"}',
                { scriptKind: ScriptKind.JSON }
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/@scope/dependency/lib/index.d.ts',
                'export type Dependency = string;',
                undefined
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/package/package.json',
                '{"name":"package"}',
                { scriptKind: ScriptKind.JSON }
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/@scope/dependency/package.json',
                '{"name":"@scope/dependency"}',
                { scriptKind: ScriptKind.JSON }
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/@scope/dependency/lib/index.d.ts',
                'export type Dependency = string;',
                undefined
            ]
        ]);
    });

    test('preserves the first virtual package file across duplicate package and resolution paths', function () {
        const createSourceFile = fake();
        const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

        declarationProjectsFor(
            TypeScriptMorphProject,
            [
                { filePath: 'package.json', content: '{"name":"package"}' },
                { filePath: 'package.json', content: '{"name":"package"}' }
            ],
            [ {
                packageName: 'package',
                packageFiles: [ { filePath: './package.json', content: '{"name":"replacement"}' } ]
            } ]
        );

        assert.deepStrictEqual(createSourceFile.args, [
            [
                '/workspace/.packtory-type-integrity/node_modules/package/package.json',
                '{"name":"package"}',
                { scriptKind: ScriptKind.JSON }
            ],
            [
                '/workspace/.packtory-type-integrity/node_modules/package/package.json',
                '{"name":"package"}',
                { scriptKind: ScriptKind.JSON }
            ]
        ]);
    });

    suite('public consumer entrypoints', function () {
        test('adds a public consumer import file for root package types', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            const projects = declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'package.json', content: '{"types":"./index.d.ts"}' },
                { filePath: 'index.d.ts', content: 'export declare const value: number;' }
            ]);

            assert.deepStrictEqual(firstProject(projects).publicEntrypointPaths, [
                '.packtory-consumer-entrypoints.ts'
            ]);
            assertConsumerSources(createSourceFile, consumerEntrypointFilePath, [ 'import "package";\n' ]);
        });

        test('adds public consumer imports for explicit package exports', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            declarationProjectsFor(TypeScriptMorphProject, [
                {
                    filePath: 'package.json',
                    content: JSON.stringify({
                        exports: {
                            '.': { types: './index.d.ts', import: './index.js' },
                            './feature.js': { types: './feature.d.ts', import: './feature.js' },
                            './private/*.js': { types: './private/*.d.ts', import: './private/*.js' },
                            './blocked.js': null
                        }
                    })
                }
            ]);

            assertConsumerSources(createSourceFile, consumerEntrypointFilePath, [
                [
                    'import "package";',
                    'import "package/feature.js";',
                    ''
                ]
                    .join('\n')
            ]);
        });

        test('adds a public consumer import file for string package exports', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'package.json', content: '{"exports":"./index.js"}' }
            ]);

            assertConsumerSources(createSourceFile, consumerEntrypointFilePath, [ 'import "package";\n' ]);
        });

        test('adds a public consumer import file for array package exports', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'package.json', content: '{"exports":["./index.js"]}' }
            ]);

            assertConsumerSources(createSourceFile, consumerEntrypointFilePath, [ 'import "package";\n' ]);
        });

        test('adds a public consumer import file for conditional root exports', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'package.json', content: '{"exports":{"types":"./index.d.ts","import":"./index.js"}}' }
            ]);

            assertConsumerSources(createSourceFile, consumerEntrypointFilePath, [ 'import "package";\n' ]);
        });

        test('adds public consumer imports for each legacy package root field', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'package.json', content: '{"typings":"./index.d.ts"}' }
            ]);
            declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'package.json', content: '{"main":"./index.js"}' }
            ]);

            assertConsumerSources(createSourceFile, consumerEntrypointFilePath, [
                'import "package";\n',
                'import "package";\n'
            ]);
        });

        test('finds the manifest by file name', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'index.d.ts', content: 'export declare const value: number;' },
                { filePath: 'nested/package.json', content: '{"types":"./wrong.d.ts"}' },
                { filePath: 'package.json', content: '{"types":"./index.d.ts"}' }
            ]);

            assertConsumerSources(createSourceFile, consumerEntrypointFilePath, [ 'import "package";\n' ]);
        });

        test('does not add a public consumer import file without public entrypoints', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            const checkedProjects = [
                declarationProjectsFor(TypeScriptMorphProject, []),
                declarationProjectsFor(TypeScriptMorphProject, [ { filePath: 'package.json', content: 'null' } ]),
                declarationProjectsFor(TypeScriptMorphProject, [ {
                    filePath: 'package.json',
                    content: '{"exports":{}}'
                } ]),
                declarationProjectsFor(TypeScriptMorphProject, [
                    { filePath: 'package.json', content: '{"exports":{".":null,"./blocked.js":null}}' }
                ]),
                declarationProjectsFor(TypeScriptMorphProject, [
                    {
                        filePath: 'package.json',
                        content: '{"exports":{"import":"./index.js","./private/*.js":"./private/*.js"}}'
                    }
                ])
            ];

            assert.deepStrictEqual(
                checkedProjects.map(function (projects) {
                    return firstProject(projects).publicEntrypointPaths;
                }),
                [ [], [], [], [], [] ]
            );
            assert.deepStrictEqual(createdSourceFiles(createSourceFile, consumerEntrypointFilePath), []);
        });

        test('adds public consumer imports for package specifiers used by JavaScript files', function () {
            const createSourceFile = fake();
            const TypeScriptMorphProject = createProjectFixture({ createSourceFile });

            const projects = declarationProjectsFor(TypeScriptMorphProject, [
                { filePath: 'package.json', content: '{"types":"./index.d.ts"}' },
                {
                    filePath: 'index.js',
                    content: [
                        'import "@scope/core/public.js";',
                        'import "@scope/core/public.js";',
                        'import "./local.js";',
                        'import "../parent.js";',
                        'import "/absolute.js";',
                        'import "#internal";',
                        'import "node:path";',
                        'export { value } from "dependency";',
                        'export const value = 1;'
                    ]
                        .join('\n')
                },
                { filePath: 'index.d.ts', content: 'import "declaration-only";\n' },
                { filePath: 'index.js.map', content: 'import "source-map-only";\n' }
            ]);

            assert.deepStrictEqual(firstProject(projects).publicEntrypointPaths, [
                '.packtory-consumer-entrypoints.ts',
                '.packtory-javascript-imports.ts'
            ]);
            assertConsumerSources(createSourceFile, javaScriptImportFilePath, [
                [
                    'import "@scope/core/public.js";',
                    'import "dependency";',
                    ''
                ]
                    .join('\n')
            ]);
        });
    });

    test('moduleSpecifiersOf() reads import and export specifiers of the installed declaration', function () {
        const sourceFile = createFakeSourceFile({
            imports: [ moduleSpecifier('./leaf.js') ],
            exports: [ moduleSpecifier('./other.js'), moduleSpecifier(undefined) ]
        });
        const getSourceFileOrThrow = fake.returns(sourceFile);
        const TypeScriptMorphProject = createProjectFixture({ getSourceFileOrThrow });

        const specifiers = firstProject(declarationProjectsFor(TypeScriptMorphProject)).moduleSpecifiersOf(
            'nested/index.d.ts'
        );

        assert.deepStrictEqual(specifiers, [ './leaf.js', './other.js' ]);
        assert.deepStrictEqual(getSourceFileOrThrow.args, [
            [ '/workspace/.packtory-type-integrity/node_modules/package/nested/index.d.ts' ]
        ]);
    });
});
