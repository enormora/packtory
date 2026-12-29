import type { ArtifactModuleReference } from '../dependency-scanner/artifact-module-reference.ts';
import type { SourceMapTransformSequence } from '../source-transformation/text-edits.ts';
import type { BundleSubstitutionSource } from './linked-bundle.ts';
import {
    createPathReplacementLookup,
    ownsSourcePath,
    type Replacements
} from './replacement-lookup.ts';
import type { ResourceGraph, ResourceModuleReference } from './resource-graph.ts';
import { collectImportRequirements } from './import-requirements.ts';
import {
    replaceImportPathsWithTransform,
    type ImportPathDependencyReference,
    type ImportPathReplacementResult
} from './source-modifier/import-paths.ts';
import { createSubstitutedResourceGraph, type SubstitutedResourceGraph } from './substituted-resource-graph.ts';

type ResourceGraphNode = Parameters<Parameters<ResourceGraph['traverse']>[0]>[0];
type DiscoveredResourceData = Extract<ResourceGraphNode['data'], {
    readonly isGeneratedManifest?: never;
    readonly isExplicitlyIncluded: false;
}>;
type ConnectTo = ReturnType<SubstitutedResourceGraph['add']>;
type OutstandingConnections = { readonly connectTo: ConnectTo; readonly targets: readonly string[]; };

function contentWithReplacements(
    data: DiscoveredResourceData,
    replacements: Replacements
): ImportPathReplacementResult {
    return replaceImportPathsWithTransform(
        data.project,
        data.fileDescription.inputFilePath,
        data.fileDescription.content,
        replacements.importPathReplacements
    );
}

function fallbackDependencyReferences(replacements: Replacements): readonly ImportPathDependencyReference[] {
    return Array.from(replacements.importPathReplacements.values(), function (replacement) {
        return {
            name: replacement.packageName,
            sourceSpecifier: replacement.emittedSpecifier,
            emittedSpecifier: replacement.emittedSpecifier
        };
    });
}

function referenceWithReplacement(
    binding: ResourceModuleReference,
    replacements: Replacements
): ArtifactModuleReference {
    if (binding.type !== undefined) {
        return binding;
    }
    const { artifactReference: reference, replacementSourcePath } = binding;
    const replacement = replacements.importPathReplacements.get(replacementSourcePath);
    if (replacement === undefined) {
        return reference;
    }
    return {
        type: 'linked-code',
        sourceSpecifier: reference.sourceSpecifier,
        emittedSpecifier: replacement.emittedSpecifier,
        packageName: replacement.packageName,
        targetFilePath: reference.targetFilePath
    };
}

function addNodeWithReplacements(
    substitutedGraph: SubstitutedResourceGraph,
    identifier: string,
    data: DiscoveredResourceData,
    replacements: Replacements
): ConnectTo {
    const isSubstituted = replacements.importPathReplacements.size > 0;
    const replacementResult = contentWithReplacements(data, replacements);
    const dependencyReferences = replacementResult.sourceMapTransform === undefined
        ? fallbackDependencyReferences(replacements)
        : replacementResult.dependencyReferences;
    const sourceMapTransformsByTargetPath = replacementResult.sourceMapTransform === undefined
        ? new Map<string, SourceMapTransformSequence>()
        : new Map<string, SourceMapTransformSequence>([
            [ data.fileDescription.targetFilePath, [ replacementResult.sourceMapTransform ] ]
        ]);
    return substitutedGraph.add(identifier, {
        fileDescription: { ...data.fileDescription, content: replacementResult.content },
        moduleReferences: data.moduleReferences.map(function (reference) {
            return referenceWithReplacement(reference, replacements);
        }),
        externalDependencies: data.externalDependencies,
        bundleDependencies: dependencyReferences,
        substitutedInputFilePathsByPackageName: replacements.substitutedInputFilePathsByPackageName,
        sourceMapTransformsByTargetPath,
        isSubstituted,
        isExplicitlyIncluded: data.isExplicitlyIncluded
    });
}

export function substituteDependencies(
    resourceGraph: ResourceGraph,
    bundleDependencies: readonly BundleSubstitutionSource[],
    bundlePeerDependencies: readonly BundleSubstitutionSource[]
): SubstitutedResourceGraph {
    const findPathReplacements = createPathReplacementLookup(bundleDependencies, bundlePeerDependencies);
    const substitutedGraph = createSubstitutedResourceGraph();
    const outstandingConnections: OutstandingConnections[] = [];
    function substituteDiscoveredFile(
        filePath: string,
        data: DiscoveredResourceData,
        adjacentNodeIdentifiers: ReadonlySet<string>
    ): OutstandingConnections {
        const requests = bundleDependencies.length > 0 || bundlePeerDependencies.length > 0
            ? collectImportRequirements(
                data.project?.getSourceFile(data.fileDescription.inputFilePath),
                adjacentNodeIdentifiers
            )
            : [];
        const replacements = findPathReplacements(requests);
        const connectTo = addNodeWithReplacements(substitutedGraph, filePath, data, replacements);
        const targets = Array.from(adjacentNodeIdentifiers).filter(function (file) {
            return !replacements.importPathReplacements.has(file);
        });
        return { connectTo, targets };
    }

    function substituteNode(node: ResourceGraphNode): void {
        if (
            !node.data.isExplicitlyIncluded && bundlePeerDependencies.some(function (peer) {
                return ownsSourcePath(node.identifier, peer);
            })
        ) {
            return;
        }

        const { data } = node;
        if (data.isGeneratedManifest || data.isExplicitlyIncluded) {
            substitutedGraph.addLeaf(node.identifier, data);
            return;
        }

        outstandingConnections.push(substituteDiscoveredFile(node.identifier, data, node.adjacentNodeIdentifiers));
    }

    resourceGraph.traverse(substituteNode);

    for (const { connectTo, targets } of outstandingConnections) {
        for (const target of targets) {
            connectTo(target);
        }
    }

    return substitutedGraph;
}
