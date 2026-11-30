import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { InMemoryFileSystemHost, ModuleKind, ModuleResolutionKind, Project, type ProjectOptions } from 'ts-morph';
import type { FileSystemAdapters } from './typescript-file-host.ts';
import {
    createTypescriptProjectAnalyzer,
    type TypescriptProjectAnalyzer,
    type TypescriptProjectAnalyzerDependencies
} from './typescript-project-analyzer.ts';

type ObservedProject = {
    readonly options: ProjectOptions;
    readonly instance: Project;
};

type AnalyzerFixture = {
    readonly analyzer: TypescriptProjectAnalyzer;
    readonly projects: readonly ObservedProject[];
};

type ScannerMode = {
    readonly resolveDeclarationFiles: boolean;
    readonly expectedCompilerOptions: Readonly<NonNullable<ProjectOptions['compilerOptions']>>;
};

function assertSingleProject(projects: readonly ObservedProject[]): ObservedProject {
    assert.strictEqual(projects.length, 1);
    return projects[0] ?? assert.fail('Expected an observed project');
}

function createAnalyzerFixture(
    fileSystemAdapters: FileSystemAdapters,
    getReferencedModules: TypescriptProjectAnalyzerDependencies['getReferencedModules']
): AnalyzerFixture {
    const projects: ObservedProject[] = [];
    return {
        analyzer: createTypescriptProjectAnalyzer({
            createProject(options) {
                const instance = new Project(options);
                projects.push({ options, instance });
                return instance;
            },
            getReferencedModules,
            fileSystemAdapters
        }),
        projects
    };
}

type VirtualManifestFactory = FileSystemAdapters['withVirtualPackageManifest'];
type ObservedFileHosts = {
    readonly adapters: FileSystemAdapters;
    readonly virtualized: InMemoryFileSystemHost;
    readonly withVirtualPackageManifest: SinonSpy<
        Parameters<VirtualManifestFactory>,
        ReturnType<VirtualManifestFactory>
    >;
};

function observedFileHosts(): ObservedFileHosts {
    const withoutFilter = new InMemoryFileSystemHost();
    const filteringDeclarations = new InMemoryFileSystemHost();
    const virtualized = new InMemoryFileSystemHost();
    const withVirtualPackageManifest = fake.returns<
        Parameters<VirtualManifestFactory>,
        ReturnType<VirtualManifestFactory>
    >(
        virtualized
    );
    return {
        virtualized,
        adapters: {
            fileSystemHostWithoutFilter: withoutFilter,
            fileSystemHostFilteringDeclarationFiles: filteringDeclarations,
            withVirtualPackageManifest
        },
        withVirtualPackageManifest
    };
}

const mainPackageManifest = { type: 'module' } as const;
const commonCompilerOptions = {
    allowJs: true,
    module: ModuleKind.Node16,
    esModuleInterop: true,
    maxNodeModuleJsDepth: 1,
    noEmit: true,
    moduleResolution: ModuleResolutionKind.Node16,
    noLib: true,
    resolveJsonModule: true,
    skipLibCheck: true,
    resolvePackageJsonImports: true
};

async function assertLazyProjectCreation(mode: ScannerMode): Promise<void> {
    const { adapters, virtualized, withVirtualPackageManifest } = observedFileHosts();
    await virtualized.writeFile('/foo/dependency.d.ts', 'export declare const value: string;');
    const { analyzer, projects } = createAnalyzerFixture(adapters, fake.returns([]));
    const project = analyzer.analyzeProject('/foo', {
        resolveDeclarationFiles: mode.resolveDeclarationFiles,
        mainPackageManifest
    });

    const { options: { fileSystem, compilerOptions } } = assertSingleProject(projects);
    assert.strictEqual(fileSystem, virtualized);
    assert.deepStrictEqual(compilerOptions, mode.expectedCompilerOptions);
    assert.deepStrictEqual(withVirtualPackageManifest.args, [ [
        mode.resolveDeclarationFiles
            ? adapters.fileSystemHostWithoutFilter
            : adapters.fileSystemHostFilteringDeclarationFiles,
        '/foo',
        mainPackageManifest
    ] ]);
    assert.deepStrictEqual(project.getProject().getSourceFiles(), []);
}

suite('typescript-project-analyzer', function () {
    test('creates a runtime project without eagerly reading sources', async function () {
        await assertLazyProjectCreation({
            resolveDeclarationFiles: false,
            expectedCompilerOptions: { ...commonCompilerOptions, typeRoots: [], types: [] }
        });
    });

    test('creates a declaration project without eagerly reading sources', async function () {
        await assertLazyProjectCreation({
            resolveDeclarationFiles: true,
            expectedCompilerOptions: commonCompilerOptions
        });
    });

    test('getReferencedModules() returns an empty array for a missing source file', function () {
        const { adapters } = observedFileHosts();
        const getReferencedModules = fake.returns([]);
        const { analyzer } = createAnalyzerFixture(adapters, getReferencedModules);

        const project = analyzer.analyzeProject('/foo', { resolveDeclarationFiles: false, mainPackageManifest });

        assert.deepStrictEqual(project.getReferencedModules('/foo/bar.js'), []);
        assert.strictEqual(getReferencedModules.callCount, 0);
    });

    test('getProject() exposes the underlying ts-morph project instance', function () {
        const { adapters } = observedFileHosts();
        const { analyzer, projects } = createAnalyzerFixture(adapters, fake.returns([]));

        const project = analyzer.analyzeProject('/foo', { resolveDeclarationFiles: false, mainPackageManifest });

        assert.strictEqual(project.getProject(), assertSingleProject(projects).instance);
    });

    test('getReferencedModules() returns the referenced module descriptors', async function () {
        const references: ReturnType<TypescriptProjectAnalyzerDependencies['getReferencedModules']> = [
            {
                kind: 'local-code',
                filePath: '/foo/b.d.ts',
                sourceSpecifier: './b.d.ts',
                emittedSpecifier: './b.d.ts'
            },
            {
                kind: 'local-code',
                filePath: '/foo/c.js',
                sourceSpecifier: './c.js',
                emittedSpecifier: './c.js'
            }
        ];
        const getReferencedModules = fake.returns(references);
        const { adapters, virtualized } = observedFileHosts();
        await virtualized.writeFile('/foo/a.js', 'import "./b.d.ts"; import "./c.js";');
        const { analyzer } = createAnalyzerFixture(adapters, getReferencedModules);
        const project = analyzer.analyzeProject('/foo', { resolveDeclarationFiles: false, mainPackageManifest });

        assert.deepStrictEqual(project.getReferencedModules('/foo/a.js'), references);
        const sourceFile = project.getProject().getSourceFileOrThrow('/foo/a.js');
        assert.deepStrictEqual(getReferencedModules.args, [ [ sourceFile, '/foo/package.json' ] ]);
    });

    test('passes the configured mainPackageManifest into the virtual file-system overlay', function () {
        const { adapters, withVirtualPackageManifest } = observedFileHosts();
        const { analyzer } = createAnalyzerFixture(adapters, fake.returns([]));
        const manifest = { type: 'module' as const, imports: { '#foo': './source/foo.js' } };

        analyzer.analyzeProject('/foo', { resolveDeclarationFiles: false, mainPackageManifest: manifest });

        assert.deepStrictEqual(withVirtualPackageManifest.args, [ [
            adapters.fileSystemHostFilteringDeclarationFiles,
            '/foo',
            manifest
        ] ]);
    });
});
