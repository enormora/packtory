import type { Maybe } from 'true-myth';
import type { Project } from 'ts-morph';
import { packageManifestFilePath } from '../common/package-layout.ts';
import { createNodeIndex, visitReachableNodes } from '../directed-graph/indexed-graph.ts';
import {
    artifactReference,
    type BoundModuleReference,
    type ExternalPackageArtifactModuleReference,
    type ExternalModuleReference,
    type LocalModuleSpecifier,
    type ScannedArtifactReference
} from './artifact-module-reference.ts';
import {
    createExternalDependencyCollector,
    mergeExternalDependencies,
    type ExternalDependencies
} from './external-dependencies.ts';
import type { TypescriptProject } from './typescript-project-analyzer.ts';

type DependencyProject = Pick<TypescriptProject, 'getProject'>;

export type ScannedDependencyNodeData = {
    readonly sourceMapFilePath: Maybe<string>;
    readonly project?: DependencyProject | undefined;
    readonly isGeneratedManifest?: never;
};

type GeneratedManifestNodeData = {
    readonly isGeneratedManifest: true;
};

type ScannedNodeData = Pick<ScannedDependencyNodeData, 'isGeneratedManifest' | 'project'> & {
    readonly sourceMapLocation: Maybe<LocalFileLocation>;
    readonly moduleReferences: readonly BoundModuleReference<DependencyNode>[];
};
type DependencyGraphNodeData = GeneratedManifestNodeData | ScannedNodeData;
type DependencyNode = LocalFileLocation & {
    readonly data: DependencyGraphNodeData;
    readonly adjacentNodes: ReadonlySet<DependencyNode>;
};

type LocalFileLocation = {
    readonly filePath: string;
    readonly targetFilePath: string;
};

type ScannedLocalFile = LocalFileLocation & {
    readonly directDependencies: ReadonlySet<string>;
    readonly moduleReferences: readonly ScannedArtifactReference[];
    readonly project?: Project | undefined;
    readonly isGeneratedManifest?: never;
};

type GeneratedManifestLocalFile = LocalFileLocation & {
    readonly targetFilePath: typeof packageManifestFilePath;
    readonly directDependencies: ReadonlySet<never>;
    readonly moduleReferences: readonly [];
    readonly project?: never;
    readonly isGeneratedManifest: true;
};

export type LocalFile = GeneratedManifestLocalFile | ScannedLocalFile;

export type DependencyFiles = {
    readonly localFiles: readonly LocalFile[];
    readonly externalDependencies: ExternalDependencies;
};

function* accumulateLocalFiles(
    filesByPath: Readonly<Pick<Map<string, LocalFile>, 'set'>>,
    additionalSources: Iterable<DependencyFiles>
): Iterable<ExternalDependencies> {
    for (const dependencies of additionalSources) {
        for (const file of dependencies.localFiles) {
            filesByPath.set(file.filePath, file);
        }
        yield dependencies.externalDependencies;
    }
}

export function mergeDependencyFiles(
    first: DependencyFiles,
    remaining: Iterable<DependencyFiles>
): DependencyFiles {
    const filesByPath = new Map(first.localFiles.map(function (file) {
        return [ file.filePath, file ] as const;
    }));
    const externalDependencies = mergeExternalDependencies(
        first.externalDependencies,
        accumulateLocalFiles(filesByPath, remaining)
    );
    return { localFiles: Object.values(Object.fromEntries(filesByPath)), externalDependencies };
}

function sourceMapLocalFile(
    sourceMapLocation: Maybe<LocalFileLocation>,
    project: DependencyProject | undefined
): ScannedLocalFile | undefined {
    if (!sourceMapLocation.isJust) {
        return undefined;
    }

    return {
        ...sourceMapLocation.value,
        directDependencies: new Set(),
        moduleReferences: [],
        project: project?.getProject()
    };
}

function generatedManifestFile(filePath: string): GeneratedManifestLocalFile {
    return {
        filePath,
        targetFilePath: packageManifestFilePath,
        directDependencies: new Set<never>(),
        moduleReferences: [],
        isGeneratedManifest: true
    };
}

type RootedDependencyFiles = DependencyFiles & {
    readonly entryFile: LocalFile;
};

export type DependencyReferencePath = (file: Pick<ScannedLocalFile, 'filePath' | 'isGeneratedManifest'>) => string;
const registeredDependencyNode = Symbol('registered dependency node');
export type DependencyEndpoint = {
    readonly [registeredDependencyNode]: DependencyNode;
};
type ScannedDependency = DependencyEndpoint & {
    readonly addLocalModuleReference: (reference: LocalModuleSpecifier, dependency: DependencyEndpoint) => void;
    readonly addExternalModuleReference: (reference: ExternalModuleReference) => void;
};

export type DependencyGraph<TEntry extends string = string> = {
    addDependency: (filePath: string, data: ScannedDependencyNodeData) => ScannedDependency;
    addGeneratedManifest: (filePath: string) => DependencyEndpoint;
    dependencyAt: (filePath: string) => DependencyEndpoint | undefined;
    flatten: (startFilePath: TEntry) => RootedDependencyFiles;
};

function targetPathOf(file: LocalFileLocation): string {
    return file.targetFilePath;
}

export function createDependencyGraph(referencePathFor: DependencyReferencePath): DependencyGraph {
    const dependencies = createNodeIndex<string, DependencyEndpoint>();

    function place(filePath: string): LocalFileLocation {
        return { filePath, targetFilePath: referencePathFor({ filePath }) };
    }

    function registerDependency(
        location: LocalFileLocation,
        data: DependencyGraphNodeData,
        adjacentNodes: ReadonlySet<DependencyNode>
    ): DependencyEndpoint {
        const endpoint = { [registeredDependencyNode]: { ...location, data, adjacentNodes } };
        dependencies.register(location.filePath, endpoint);
        return endpoint;
    }

    return {
        addDependency(filePath, data) {
            const moduleReferences: BoundModuleReference<DependencyNode>[] = [];
            const adjacentNodes = new Set<DependencyNode>();
            const endpoint = registerDependency(place(filePath), {
                project: data.project,
                sourceMapLocation: data.sourceMapFilePath.map(place),
                moduleReferences
            }, adjacentNodes);
            return {
                ...endpoint,
                addLocalModuleReference({ kind, sourceSpecifier, emittedSpecifier }, dependency) {
                    const target = dependency[registeredDependencyNode];
                    adjacentNodes.add(target);
                    moduleReferences.push({ kind, sourceSpecifier, emittedSpecifier, target });
                },
                addExternalModuleReference(reference) {
                    moduleReferences.push(reference);
                }
            };
        },
        addGeneratedManifest(filePath) {
            return registerDependency(
                {
                    filePath,
                    targetFilePath: packageManifestFilePath
                },
                { isGeneratedManifest: true },
                new Set()
            );
        },
        dependencyAt: dependencies.find,

        flatten(startFilePath) {
            const localFiles = new Map<string, LocalFile>();
            const externalDependencies = createExternalDependencyCollector();
            function collectArtifactReferences(
                targetFilePath: string,
                references: readonly BoundModuleReference<DependencyNode>[]
            ): readonly ScannedArtifactReference[] {
                function recordExternalReference(reference: ExternalPackageArtifactModuleReference): void {
                    externalDependencies.addReference(reference.packageName, reference, targetFilePath);
                }
                return references.map(function (reference) {
                    return artifactReference(reference, targetPathOf, recordExternalReference);
                });
            }

            function collectScannedFile(
                node: DependencyNode,
                data: ScannedNodeData
            ): ScannedLocalFile {
                const directDependencies = new Set(node.adjacentNodes.values().map(targetPathOf));
                const sourceMapFile = sourceMapLocalFile(data.sourceMapLocation, data.project);
                if (sourceMapFile !== undefined) {
                    directDependencies.add(sourceMapFile.targetFilePath);
                    localFiles.set(sourceMapFile.filePath, sourceMapFile);
                }
                return {
                    filePath: node.filePath,
                    targetFilePath: node.targetFilePath,
                    directDependencies,
                    moduleReferences: collectArtifactReferences(node.targetFilePath, data.moduleReferences),
                    project: data.project?.getProject()
                };
            }

            const start = dependencies.require(startFilePath);
            const entryFile = visitReachableNodes(start[registeredDependencyNode], function (node): LocalFile {
                const { filePath, data } = node;
                const file = data.isGeneratedManifest
                    ? generatedManifestFile(filePath)
                    : collectScannedFile(node, data);
                localFiles.set(filePath, file);
                return file;
            }, new Set());

            return {
                entryFile,
                localFiles: Array.from(localFiles.values()),
                externalDependencies: externalDependencies.collect()
            };
        }
    };
}
