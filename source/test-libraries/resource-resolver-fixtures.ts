import assert from 'node:assert';
import { fake, stub, type SinonSpy } from 'sinon';
import { Maybe } from 'true-myth';
import {
    createDependencyGraph,
    type DependencyGraph
} from '../dependency-scanner/dependency-graph.ts';
import type { DependencyScanner } from '../dependency-scanner/scanner.ts';
import { createBundleFileLocations } from '../resource-resolver/content.ts';
import {
    createResourceResolver,
    type ResourceResolver,
    type ResourceResolverDependencies
} from '../resource-resolver/resource-resolver.ts';
import { assertDeepSubset } from './deep-subset-assertion.ts';
import { createProject } from './typescript-project.ts';
import { createFakeFileManager, type FakeFileManager } from './fake-file-manager.ts';

type TransferableFile = {
    readonly inputFilePath: string;
    readonly targetFilePath: string;
    readonly content: string;
    readonly isExecutable: boolean;
};
type GraphInput = {
    readonly rootFile: string;
    readonly additionalLocalFiles?: readonly string[];
    readonly externalDependencyName?: string;
};
type GeneratedManifestFixture = {
    readonly resolver: ResourceResolver;
    readonly fileManager: FakeFileManager;
};
type ResolvedBundle = Awaited<ReturnType<ResourceResolver['resolve']>>;
type ResolvedContent = ResolvedBundle['contents'][number];

export function createTransferableFile(
    inputFilePath: string,
    targetFilePath = inputFilePath.slice(1)
): TransferableFile {
    return {
        inputFilePath,
        targetFilePath,
        content: `content:${inputFilePath}`,
        isExecutable: false
    };
}

type ScannedDependency = ReturnType<DependencyGraph['addDependency']>;
type ScanOptionsInput = Parameters<DependencyScanner['scanEntries']>[2];

function addFixtureExternalReference(
    root: ScannedDependency,
    externalDependencyName: string | undefined
): void {
    if (externalDependencyName !== undefined) {
        root.addExternalModuleReference({
            kind: 'external-package',
            packageName: externalDependencyName,
            sourceSpecifier: externalDependencyName,
            emittedSpecifier: externalDependencyName
        });
    }
}

type GraphWithRoot = {
    readonly graph: DependencyGraph;
    readonly root: ScannedDependency;
};

function graphForFiles(input: GraphInput): GraphWithRoot {
    const { rootFile, additionalLocalFiles = [], externalDependencyName } = input;
    const graph = createDependencyGraph(createBundleFileLocations('/source').targetFor);
    const typescriptProject = createProject();
    const data = {
        sourceMapFilePath: Maybe.nothing<string>(),
        project: {
            getProject() {
                return typescriptProject;
            }
        }
    };
    const root = graph.addDependency(rootFile, data);
    addFixtureExternalReference(root, externalDependencyName);

    additionalLocalFiles.forEach(function (localFile) {
        root.addLocalModuleReference(
            { kind: 'local-code', sourceSpecifier: localFile, emittedSpecifier: localFile },
            graph.addDependency(localFile, data)
        );
    });
    return { graph, root };
}

export function createGraph(input: GraphInput): DependencyGraph {
    return graphForFiles(input).graph;
}

export function graphWithGeneratedManifest(rootFile: string, manifest: string): DependencyGraph {
    const { graph, root } = graphForFiles({ rootFile });
    root.addLocalModuleReference(
        { kind: 'generated-manifest', sourceSpecifier: './package.json', emittedSpecifier: './package.json' },
        graph.addGeneratedManifest(manifest)
    );
    return graph;
}

type Overrides = {
    readonly readableFiles?: readonly string[];
    readonly scan: (
        entryFile: string,
        sourcesFolder: string,
        options: ScanOptionsInput
    ) => ReturnType<DependencyScanner['scan']>;
    readonly fileReads?: Pick<ResourceResolverDependencies['fileManager'], 'isExecutable' | 'readFile'>;
};

export function createResolver(overrides: Overrides): ResourceResolver {
    const { scan } = overrides;
    const scanEntries: ResourceResolverDependencies['dependencyScanner']['scanEntries'] = async function (
        [ entry, ...additionalEntries ],
        sourcesFolder,
        options
    ) {
        const graph = await scan(entry, sourcesFolder, options);
        const graphs = new Map([ [ entry, graph ] ]);
        for (const entryFile of additionalEntries) {
            graphs.set(entryFile, await scan(entryFile, sourcesFolder, options));
        }
        return {
            flatten(entryFile) {
                const entryGraph = graphs.get(entryFile);
                if (entryGraph === undefined) {
                    throw new Error('Missing entry graph');
                }
                return entryGraph.flatten(entryFile);
            }
        };
    };
    const readableFiles = overrides.readableFiles === undefined
        ? new Set<string>()
        : new Set(overrides.readableFiles);
    const fileManager = {
        ...createFakeFileManager(),
        async readFile(inputFilePath: string) {
            return createTransferableFile(inputFilePath).content;
        },
        ...overrides.fileReads,
        async checkReadability(fileOrFolderPath: string) {
            return { isReadable: readableFiles.has(fileOrFolderPath) };
        }
    };

    const dependencies: ResourceResolverDependencies = {
        dependencyScanner: { scanEntries },
        fileManager
    };

    return createResourceResolver(dependencies);
}

export const baseResolveOptions = {
    name: 'package-a',
    sourcesFolder: '/source',
    roots: { main: { javaScript: '/source/index.js' } } as const,
    surface: { mode: 'implicit', defaultModuleRoot: 'main' } as const,
    includeSourceMapFiles: false,
    additionalFiles: [] as readonly string[],
    mainPackageManifest: { type: 'module' as const }
};

export function configureScanForJavaScriptAndDeclarationGraphs(
    javaScriptGraph: DependencyGraph,
    declarationGraph: DependencyGraph
): SinonSpy {
    const scan = stub();
    scan.onFirstCall().resolves(javaScriptGraph);
    scan.onSecondCall().resolves(declarationGraph);
    return scan;
}

export function configureScanForThreeGraphs(
    firstGraph: DependencyGraph,
    secondGraph: DependencyGraph,
    thirdGraph: DependencyGraph
): SinonSpy {
    const scan = stub();
    scan.onFirstCall().resolves(firstGraph);
    scan.onSecondCall().resolves(secondGraph);
    scan.onThirdCall().resolves(thirdGraph);
    return scan;
}

export function configureScanForFourGraphs(
    firstGraph: DependencyGraph,
    secondGraph: DependencyGraph,
    thirdGraph: DependencyGraph,
    fourthGraph: DependencyGraph
): SinonSpy {
    const graphs = [ firstGraph, secondGraph, thirdGraph, fourthGraph ];
    let index = 0;
    return fake(async function (): Promise<DependencyGraph> {
        const graph = graphs[index];
        index += 1;
        if (graph === undefined) {
            throw new Error('Unexpected scan call');
        }
        return graph;
    });
}

export function typedBaseResolveOptions(): typeof baseResolveOptions & {
    readonly roots: {
        readonly main: { readonly javaScript: '/source/index.js'; readonly declarationFile: '/source/index.d.ts'; };
    };
} {
    return {
        ...baseResolveOptions,
        roots: { main: { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' } }
    };
}

export function hasContentSourcePath(result: ResolvedBundle, inputFilePath: string): boolean {
    return result.contents.some(function (entry) {
        return entry.fileDescription.inputFilePath === inputFilePath;
    });
}

export function assertPromotedDeclarationScan(scan: SinonSpy, inputFilePath: string): void {
    assertDeepSubset(scan, {
        callCount: 3,
        thirdCall: {
            arguments: [
                inputFilePath,
                '/source',
                {
                    includeSourceMapFiles: false,
                    resolveDeclarationFiles: true,
                    mainPackageManifest: { type: 'module' }
                }
            ]
        }
    });
}

export function assertFourthPromotedDeclarationScan(scan: SinonSpy, inputFilePath: string): void {
    assert.strictEqual(scan.callCount, 4);
    assert.deepStrictEqual(scan.getCall(3).args, [
        inputFilePath,
        '/source',
        {
            includeSourceMapFiles: false,
            resolveDeclarationFiles: true,
            mainPackageManifest: { type: 'module' }
        }
    ]);
}

export function generatedManifestFixture(graph: DependencyGraph): GeneratedManifestFixture {
    const dependencyScanner = { scanEntries: fake.resolves(graph) };
    const fileManager = createFakeFileManager();
    return { resolver: createResourceResolver({ dependencyScanner, fileManager }), fileManager };
}

export function findGeneratedManifestResource(result: ResolvedBundle): ResolvedContent {
    const manifestResource = result.contents.find(function (entry) {
        return entry.fileDescription.targetFilePath === 'package.json';
    });
    if (manifestResource === undefined) {
        assert.fail('expected generated manifest resource');
    }
    return manifestResource;
}

export function assertGeneratedManifestResource(manifestResource: ResolvedContent): void {
    assertDeepSubset(manifestResource, {
        isGeneratedManifest: true,
        fileDescription: {
            content: '{\n    "type": "module"\n}\n',
            isExecutable: false
        }
    });
}
