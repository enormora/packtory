import type { DistributedOmit, Except } from 'type-fest';
import type { SourceMapTransformSequence } from '../source-transformation/text-edits.ts';
import {
    createExternalDependencyCollector,
    type ExternalDependencies,
    type NamedDependencySpecifierReference
} from '../dependency-scanner/external-dependencies.ts';
import {
    createBoundNode,
    createNodeIndex,
    type BoundNode,
    type ConnectableNode,
    visitReachableNodes,
    visitRoots
} from '../directed-graph/indexed-graph.ts';
import type { ResolvedContent } from '../resource-resolver/resolved-bundle.ts';
import type { LinkedBundle, LinkedDiscoveredResource } from './linked-bundle.ts';

type LeafContent = { readonly isExplicitlyIncluded: true; } | { readonly isGeneratedManifest: true; };

type SubstitutedLeafResource = Extract<ResolvedContent, LeafContent> & {
    readonly isSubstituted: false;
};
type SubstitutedResource = LinkedDiscoveredResource | SubstitutedLeafResource;

type SubstitutedLeafData = DistributedOmit<SubstitutedLeafResource, 'directDependencies' | 'isSubstituted'>;
type SubstitutedDiscoveredData = Except<LinkedDiscoveredResource, 'directDependencies'> & {
    readonly externalDependencies: readonly NamedDependencySpecifierReference[];
    readonly bundleDependencies: readonly NamedDependencySpecifierReference[];
    readonly substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>;
    readonly sourceMapTransformsByTargetPath: ReadonlyMap<string, SourceMapTransformSequence>;
};
type SubstitutedResourceGraphNodeData = SubstitutedDiscoveredData | SubstitutedLeafData;
type ResourceNode = ConnectableNode<string, SubstitutedResourceGraphNodeData>;
type ReachableResource = BoundNode<string, SubstitutedResourceGraphNodeData>;

type FlattenedSubstitution = Except<LinkedBundle, 'contents' | 'name' | 'roots' | 'surface'> & {
    readonly contents: readonly SubstitutedResource[];
};

export type SubstitutedResourceGraph = {
    add: (filePath: string, data: SubstitutedDiscoveredData) => (targetPath: string) => void;
    addLeaf: (filePath: string, data: SubstitutedLeafData) => void;
    flatten: (
        rootFilePaths: readonly string[],
        additionalRootPaths: (retained: RetainedSubstitution) => readonly string[]
    ) => FlattenedSubstitution;
};

type RetainedSubstitution = {
    readonly inputFilePaths: ReadonlySet<string>;
    readonly substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>;
};

type FlattenCollectors = {
    readonly collect: (node: ReachableResource) => void;
    readonly contents: readonly SubstitutedResource[];
    readonly linkedBundleDependencies: () => ExternalDependencies;
    readonly substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>;
    readonly sourceMapTransformsByTargetPath: ReadonlyMap<string, SourceMapTransformSequence>;
    readonly externalDependencies: () => ExternalDependencies;
};

type MutableSourceMapTransformRecord = {
    readonly get: (key: string) => SourceMapTransformSequence | undefined;
    readonly set: (key: string, value: SourceMapTransformSequence) => unknown;
};

function collectSubstitutedInputFilePaths(
    target: Readonly<Pick<Map<string, Set<string>>, 'get' | 'set'>>,
    source: ReadonlyMap<string, ReadonlySet<string>>
): void {
    for (const [ packageName, inputFilePaths ] of source) {
        const existing = target.get(packageName);
        if (existing === undefined) {
            target.set(packageName, new Set(inputFilePaths));
        } else {
            for (const inputFilePath of inputFilePaths) {
                existing.add(inputFilePath);
            }
        }
    }
}

function collectSourceMapTransforms(
    sourceMapTransformsByTargetPath: MutableSourceMapTransformRecord,
    source: ReadonlyMap<string, SourceMapTransformSequence>
): void {
    for (const [ targetPath, transforms ] of source) {
        const existing = sourceMapTransformsByTargetPath.get(targetPath);
        sourceMapTransformsByTargetPath.set(
            targetPath,
            existing === undefined ? transforms : [ ...existing, ...transforms ]
        );
    }
}

function createFlattenCollectors(): FlattenCollectors {
    const contents: SubstitutedResource[] = [];
    const linkedBundleDependencies = createExternalDependencyCollector();
    const substitutedInputFilePathsByPackageName = new Map<string, Set<string>>();
    const sourceMapTransformsByTargetPath = new Map<string, SourceMapTransformSequence>();
    const externalDependencies = createExternalDependencyCollector();
    function collectDiscovered(
        data: SubstitutedDiscoveredData,
        dependencies: ReadonlySet<ReachableResource>
    ): void {
        const {
            bundleDependencies,
            externalDependencies: fileExternalDependencies,
            substitutedInputFilePathsByPackageName: fileSubstitutions,
            sourceMapTransformsByTargetPath: fileTransforms,
            ...file
        } = data;
        contents.push({
            ...file,
            directDependencies: new Set(
                dependencies.values().map(function (node) {
                    return node.view.data.fileDescription.targetFilePath;
                })
            )
        });

        linkedBundleDependencies.addReferences(bundleDependencies, file.fileDescription.targetFilePath);
        collectSubstitutedInputFilePaths(substitutedInputFilePathsByPackageName, fileSubstitutions);
        collectSourceMapTransforms(sourceMapTransformsByTargetPath, fileTransforms);
        externalDependencies.addReferences(fileExternalDependencies, file.fileDescription.targetFilePath);
    }

    function collect(node: ReachableResource): void {
        const { data } = node.view;
        if (data.isGeneratedManifest || data.isExplicitlyIncluded) {
            contents.push({ ...data, isSubstituted: false, directDependencies: new Set<never>() });
        } else {
            collectDiscovered(data, node.adjacentNodes);
        }
    }

    return {
        collect,
        contents,
        linkedBundleDependencies: linkedBundleDependencies.collect,
        substitutedInputFilePathsByPackageName,
        sourceMapTransformsByTargetPath,
        externalDependencies: externalDependencies.collect
    };
}

function explicitlyIncludedNodes(nodes: Iterable<ResourceNode>): readonly ReachableResource[] {
    const included: ReachableResource[] = [];
    visitRoots(nodes, function (node) {
        if (node.view.data.isExplicitlyIncluded) {
            included.push(node);
        }
    });
    return included;
}

export function createSubstitutedResourceGraph(): SubstitutedResourceGraph {
    const nodes = createNodeIndex<string, ResourceNode>();
    function register(filePath: string, data: SubstitutedResourceGraphNodeData): ResourceNode {
        const node = createBoundNode(filePath, data);
        nodes.register(filePath, node);
        return node;
    }

    return {
        add(filePath, data) {
            const node = register(filePath, data);
            return function (targetPath) {
                node.connect(nodes.require(targetPath));
            };
        },

        addLeaf(filePath, data) {
            register(filePath, data);
        },

        flatten(rootFilePaths, additionalRootPaths) {
            const {
                collect,
                contents,
                linkedBundleDependencies,
                substitutedInputFilePathsByPackageName,
                sourceMapTransformsByTargetPath,
                externalDependencies
            } = createFlattenCollectors();

            const explicit = explicitlyIncludedNodes(nodes.values());
            const inputFilePaths = new Set(
                explicit.values().map(function (node) {
                    return node.view.identifier;
                })
            );
            const queued = new Set<ReachableResource>();
            function collectFrom(node: ReachableResource): void {
                if (!queued.has(node)) {
                    visitReachableNodes(node, function (current) {
                        inputFilePaths.add(current.view.identifier);
                        collect(current);
                    }, queued);
                }
            }
            function collectFromPath(root: string): void {
                collectFrom(nodes.require(root));
            }
            rootFilePaths.forEach(collectFromPath);
            additionalRootPaths({ inputFilePaths, substitutedInputFilePathsByPackageName }).forEach(collectFromPath);
            explicit.forEach(collectFrom);

            return {
                contents,
                linkedBundleDependencies: linkedBundleDependencies(),
                substitutedInputFilePathsByPackageName,
                sourceMapTransformsByTargetPath,
                externalDependencies: externalDependencies()
            };
        }
    };
}
