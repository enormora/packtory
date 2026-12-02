import { Maybe } from 'true-myth/maybe';
import type { MainPackageManifest } from '../configuration/package-manifest.ts';
import { isCodeFile } from '../common/code-files.ts';
import type { LocalModuleReference } from './artifact-module-reference.ts';
import {
    createDependencyGraph,
    type DependencyEndpoint,
    type DependencyGraph,
    type DependencyReferencePath,
    type ScannedDependencyNodeData
} from './dependency-graph.ts';
import type { SourceMapFileLocator } from './source-map-file-locator.ts';
import { moduleReferenceKind } from './source-file-references.ts';
import type { TypescriptProject, TypescriptProjectAnalyzer } from './typescript-project-analyzer.ts';

type ScanOptions = {
    readonly includeSourceMapFiles: boolean;
    readonly resolveDeclarationFiles: boolean;
    readonly mainPackageManifest: MainPackageManifest;
};

type ScanOptionsInput = {
    readonly mainPackageManifest: MainPackageManifest;
    readonly includeSourceMapFiles?: boolean;
    readonly resolveDeclarationFiles?: boolean;
};

export type DependencyScannerDependencies = {
    readonly sourceMapFileLocator: SourceMapFileLocator;
    readonly typescriptProjectAnalyzer: {
        readonly analyzeProject: (
            ...parameters: Parameters<TypescriptProjectAnalyzer['analyzeProject']>
        ) => Promise<TypescriptProject> | TypescriptProject;
    };
};

type ScanEntries<TEntry extends string = string> = readonly [TEntry, ...(readonly TEntry[])];
type ScannedEntries<TEntry extends string> = Readonly<Pick<DependencyGraph<TEntry>, 'flatten'>>;

export type DependencyScanner = {
    scan: <TEntry extends string>(
        entryPointFile: TEntry,
        folder: string,
        options: ScanOptionsInput,
        referencePathFor: DependencyReferencePath
    ) => Promise<ScannedEntries<TEntry>>;
    scanEntries: <TEntry extends string>(
        entryPointFiles: ScanEntries<TEntry>,
        folder: string,
        options: ScanOptionsInput,
        referencePathFor: DependencyReferencePath
    ) => Promise<ScannedEntries<TEntry>>;
};

type ScannableAssetReference = Exclude<
    LocalModuleReference,
    { readonly kind: typeof moduleReferenceKind.localCode; }
>;

type ScanContext = {
    readonly folder: string;
    readonly graph: DependencyGraph;
    readonly options: Required<ScanOptions>;
    readonly project: TypescriptProject;
};

function addAssetDependency(graph: DependencyGraph, reference: ScannableAssetReference): DependencyEndpoint {
    if (reference.kind === moduleReferenceKind.generatedManifest) {
        return graph.addGeneratedManifest(reference.filePath);
    }
    return graph.addDependency(reference.filePath, {
        sourceMapFilePath: Maybe.nothing<string>()
    });
}

export function createDependencyScanner(
    dependencyScannerDependencies: Readonly<DependencyScannerDependencies>
): DependencyScanner {
    const { sourceMapFileLocator, typescriptProjectAnalyzer } = dependencyScannerDependencies;

    async function getDependencyNodeData(
        context: ScanContext,
        inputFilePath: string
    ): Promise<ScannedDependencyNodeData> {
        const sourceMapFilePath = context.options.includeSourceMapFiles && isCodeFile(inputFilePath)
            ? await sourceMapFileLocator.locate(inputFilePath, context.folder)
            : Maybe.nothing<string>();
        return { sourceMapFilePath, project: context.project };
    }

    async function scanDependenciesOfReference(
        context: ScanContext,
        reference: LocalModuleReference
    ): Promise<DependencyEndpoint> {
        if (reference.kind !== moduleReferenceKind.localCode) {
            return addAssetDependency(context.graph, reference);
        }
        const references = context.project.getReferencedModules(reference.filePath);
        const dependency = context.graph.addDependency(
            reference.filePath,
            await getDependencyNodeData(context, reference.filePath)
        );
        for (const moduleReference of references) {
            if (moduleReference.kind === moduleReferenceKind.externalPackage) {
                dependency.addExternalModuleReference(moduleReference);
            } else {
                const target = context.graph.dependencyAt(moduleReference.filePath) ??
                    await scanDependenciesOfReference(context, moduleReference);
                dependency.addLocalModuleReference(moduleReference, target);
            }
        }
        return dependency;
    }

    async function scanEntryReferences(
        entryPointFiles: ScanEntries,
        context: ScanContext
    ): Promise<void> {
        for (const entryPointFile of entryPointFiles) {
            if (context.graph.dependencyAt(entryPointFile) === undefined) {
                await scanDependenciesOfReference(
                    context,
                    {
                        kind: moduleReferenceKind.localCode,
                        filePath: entryPointFile,
                        sourceSpecifier: entryPointFile,
                        emittedSpecifier: entryPointFile
                    }
                );
            }
        }
    }

    async function scanEntries<TEntry extends string>(
        entryPointFiles: ScanEntries<TEntry>,
        folder: string,
        options: ScanOptionsInput,
        referencePathFor: DependencyReferencePath
    ): Promise<ScannedEntries<TEntry>> {
        const { resolveDeclarationFiles = false, includeSourceMapFiles = false, mainPackageManifest } = options;
        const scanOptions = {
            includeSourceMapFiles,
            resolveDeclarationFiles,
            mainPackageManifest
        };

        const graph = createDependencyGraph(referencePathFor);
        const project = await typescriptProjectAnalyzer.analyzeProject(folder, {
            resolveDeclarationFiles: scanOptions.resolveDeclarationFiles,
            mainPackageManifest: scanOptions.mainPackageManifest
        });

        project.includeEntryFiles(entryPointFiles);
        await scanEntryReferences(entryPointFiles, {
            folder,
            graph,
            options: scanOptions,
            project
        });

        return graph;
    }

    return {
        async scan(entryPointFile, folder, options, referencePathFor) {
            return scanEntries([ entryPointFile ], folder, options, referencePathFor);
        },

        scanEntries
    };
}
