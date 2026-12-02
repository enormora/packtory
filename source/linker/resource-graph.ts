import type { Except, DistributedOmit } from 'type-fest';
import type {
    ExternalDependencies,
    NamedDependencySpecifierReference
} from '../dependency-scanner/external-dependencies.ts';
import { createIndexedGraphTraversal, type IndexedGraphTraversal } from '../directed-graph/indexed-graph.ts';
import type { ScannedArtifactReference } from '../dependency-scanner/artifact-module-reference.ts';
import type { ResolvedBundle, ResolvedContent } from '../resource-resolver/resolved-bundle.ts';

type LeafResource = Extract<
    ResolvedContent,
    { readonly isExplicitlyIncluded: true; } | {
        readonly isGeneratedManifest: true;
    }
>;
type LeafResourceData = DistributedOmit<LeafResource, 'directDependencies'> & {
    readonly externalDependencies?: never;
};
type PackageModuleReference = Extract<ScannedArtifactReference, { readonly type: 'external-package'; }>;
type LocalModuleReference = Exclude<ScannedArtifactReference, PackageModuleReference>;
type BoundModuleReference = {
    readonly type?: never;
    readonly artifactReference: LocalModuleReference;
    readonly replacementSourcePath: string;
};
export type ResourceModuleReference = BoundModuleReference | PackageModuleReference;

type DiscoveredResource = Exclude<ResolvedContent, LeafResource>;
type GraphResourceContent = Except<DiscoveredResource, 'directDependencies' | 'moduleReferences'>;
type DiscoveredGraphReferences = {
    readonly moduleReferences: readonly ResourceModuleReference[];
    readonly externalDependencies: readonly NamedDependencySpecifierReference[];
};
type DiscoveredResourceData = DiscoveredGraphReferences & GraphResourceContent;

type ResourceGraphNodeData = DiscoveredResourceData | LeafResourceData;

export type ResourceGraph = IndexedGraphTraversal<string, ResourceGraphNodeData>;

type InputPathForTarget = (target: string) => string | undefined;

function externalDependenciesByFile(
    externalDependencies: ExternalDependencies
): ReadonlyMap<string, readonly NamedDependencySpecifierReference[]> {
    const dependenciesByTargetPath = new Map<string, NamedDependencySpecifierReference[]>();
    for (const { name, references } of externalDependencies.values()) {
        for (const { targetFilePath, sourceSpecifier, emittedSpecifier } of references) {
            const reference = { name, sourceSpecifier, emittedSpecifier };
            const existing = dependenciesByTargetPath.get(targetFilePath);
            if (existing === undefined) {
                dependenciesByTargetPath.set(targetFilePath, [ reference ]);
            } else {
                existing.push(reference);
            }
        }
    }
    return dependenciesByTargetPath;
}

function bindModuleReference(
    reference: ScannedArtifactReference,
    inputPathForTarget: InputPathForTarget
): ResourceModuleReference {
    if (reference.type === 'external-package') {
        return reference;
    }
    const { targetFilePath } = reference;
    return {
        artifactReference: reference,
        replacementSourcePath: inputPathForTarget(targetFilePath) ?? targetFilePath
    };
}

export function createGraphFromResolvedBundle(bundle: ResolvedBundle): ResourceGraph {
    const dependenciesByTargetPath = externalDependenciesByFile(bundle.externalDependencies);
    const entries = bundle.contents.values().map(function (entry) {
        return {
            identifier: entry.fileDescription.inputFilePath,
            target: entry.fileDescription.targetFilePath,
            entry,
            dependencies: entry.directDependencies
        };
    });
    return createIndexedGraphTraversal(entries, function (resource, inputPathForTarget): ResourceGraphNodeData {
        const { directDependencies, ...file } = resource;
        if (file.isGeneratedManifest || file.isExplicitlyIncluded) {
            return file;
        }
        return {
            ...file,
            moduleReferences: file.moduleReferences.map(function (reference) {
                return bindModuleReference(reference, inputPathForTarget);
            }),
            externalDependencies: dependenciesByTargetPath.get(file.fileDescription.targetFilePath) ?? []
        };
    });
}
