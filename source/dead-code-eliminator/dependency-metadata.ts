import type { SourceFile } from 'ts-morph';
import { uniqueBy } from 'remeda';
import type {
    DependencyReference,
    ExternalDependencies,
    ExternalDependency
} from '../dependency-scanner/external-dependencies.ts';
import { getModuleReferenceLiterals } from '../dependency-scanner/module-reference-literals.ts';
import type { ArtifactModuleReference } from '../dependency-scanner/artifact-module-reference.ts';
import type { AnalyzedBundleResource } from './analyzed-bundle.ts';
import { isCodeTargetPath } from './liveness/runtime-code.ts';
import type { FileBindings } from './reachability/binding-identifier.ts';

type MetadataBundle = {
    readonly externalDependencies: ExternalDependencies;
    readonly linkedBundleDependencies: ExternalDependencies;
    readonly substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>;
};

type AnalyzedDiscoveredResource = Extract<
    AnalyzedBundleResource,
    { readonly isExplicitlyIncluded: false; readonly isGeneratedManifest?: never; }
>;
type LocalDependencyReference = Extract<
    ArtifactModuleReference,
    { readonly type: 'generated-manifest' | 'local-asset' | 'local-code'; }
>;
type PackageDependencyReference = Extract<
    ArtifactModuleReference,
    { readonly type: 'external-package' | 'linked-code'; }
>;

export type SourceFileByPath = ReadonlyMap<string, Readonly<SourceFile>>;
type BundleSourceFiles = {
    readonly fileBindings: readonly Pick<FileBindings, 'sourceFile' | 'targetFilePath'>[];
};

function isPackageDependencyReference(reference: ArtifactModuleReference): reference is PackageDependencyReference {
    return reference.type === 'external-package' || reference.type === 'linked-code';
}

function isLocalDependencyReference(reference: ArtifactModuleReference): reference is LocalDependencyReference {
    return !isPackageDependencyReference(reference);
}

function survivingSpecifiersFor(
    resource: AnalyzedDiscoveredResource,
    sourceFilesByPath: SourceFileByPath
): ReadonlySet<string> {
    const sourceFile = sourceFilesByPath.get(resource.fileDescription.targetFilePath);
    if (sourceFile === undefined) {
        return new Set<string>();
    }
    return new Set(
        getModuleReferenceLiterals(sourceFile).map(function (literal) {
            return literal.getLiteralValue();
        })
    );
}

function survivingLocalTargets(
    resource: AnalyzedDiscoveredResource,
    specifiers: ReadonlySet<string>
): ReadonlySet<string> {
    return new Set(
        resource.moduleReferences.flatMap(function (reference) {
            return isLocalDependencyReference(reference) && specifiers.has(reference.emittedSpecifier)
                ? reference.targetFilePath
                : [];
        })
    );
}

function recomputeDirectDependencies(
    resource: AnalyzedDiscoveredResource,
    specifiers: ReadonlySet<string>
): AnalyzedDiscoveredResource {
    if (!isCodeTargetPath(resource.fileDescription.targetFilePath)) {
        return resource;
    }

    const survivingPaths = survivingLocalTargets(resource, specifiers);
    return {
        ...resource,
        directDependencies: new Set(
            Array.from(resource.directDependencies).filter(function (dependency) {
                return survivingPaths.has(dependency) || dependency.endsWith('.map');
            })
        )
    };
}

function referencedPackages(
    resource: AnalyzedDiscoveredResource,
    specifiers: ReadonlySet<string>
): ReadonlyMap<string, ReadonlySet<string>> {
    const packagesByName = new Map<string, ReadonlySet<string>>();
    const survivingReferences = resource
        .moduleReferences
        .filter(isPackageDependencyReference)
        .filter(function (reference) {
            return specifiers.has(reference.emittedSpecifier);
        });
    for (const reference of survivingReferences) {
        const existing = packagesByName.get(reference.packageName) ?? [];
        packagesByName.set(reference.packageName, new Set([ ...existing, reference.emittedSpecifier ]));
    }
    return packagesByName;
}

function mergeDependencyReferences(
    dependency: ExternalDependency,
    reference: DependencyReference
): readonly [DependencyReference, ...(readonly DependencyReference[])] {
    return uniqueBy([ ...dependency.references, reference ], function dependencyReferenceIdentity(value) {
        return JSON.stringify([ value.targetFilePath, value.sourceSpecifier, value.emittedSpecifier ]);
    });
}

function shouldPreserveDependencyReference(
    dependency: ExternalDependency,
    reference: DependencyReference,
    packagesByPath: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>,
    preservedReferencePaths: ReadonlySet<string>
): boolean {
    if (preservedReferencePaths.has(reference.targetFilePath)) {
        return true;
    }
    const emittedSpecifiers = packagesByPath.get(reference.targetFilePath)?.get(dependency.name);
    return emittedSpecifiers?.has(reference.emittedSpecifier) === true;
}

function recomputeDependencies(
    dependencies: ExternalDependencies,
    packagesByPath: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>,
    preservedReferencePaths: ReadonlySet<string>
): ExternalDependencies {
    const recomputed = new Map<string, ExternalDependency>();
    function addReference(dependencyName: string, reference: DependencyReference): void {
        const dependency = recomputed.get(dependencyName);
        if (dependency === undefined) {
            recomputed.set(dependencyName, {
                name: dependencyName,
                references: [ reference ]
            });
            return;
        }
        recomputed.set(dependencyName, {
            name: dependencyName,
            references: mergeDependencyReferences(dependency, reference)
        });
    }
    for (const dependency of dependencies.values()) {
        for (const reference of dependency.references) {
            if (shouldPreserveDependencyReference(dependency, reference, packagesByPath, preservedReferencePaths)) {
                addReference(dependency.name, reference);
            }
        }
    }
    return recomputed;
}

function declarationTargetPaths(contents: readonly AnalyzedBundleResource[]): ReadonlySet<string> {
    const paths = new Set<string>();
    for (const resource of contents) {
        if (resource.fileDescription.targetFilePath.endsWith('.d.ts')) {
            paths.add(resource.fileDescription.targetFilePath);
        }
    }
    return paths;
}

function filterSubstitutedSourcePaths(
    substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>,
    linkedBundleDependencies: ExternalDependencies
): ReadonlyMap<string, ReadonlySet<string>> {
    return new Map(
        Array.from(substitutedInputFilePathsByPackageName).filter(function ([ packageName ]) {
            return linkedBundleDependencies.has(packageName);
        })
    );
}

export function indexSourceFiles(loaded: BundleSourceFiles): SourceFileByPath {
    return new Map(loaded.fileBindings.map(function (binding) {
        return [ binding.targetFilePath, binding.sourceFile ];
    }));
}

function metadataForRetainedResources(
    bundle: MetadataBundle,
    contents: readonly AnalyzedBundleResource[],
    packagesByPath: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>
): MetadataBundle & { readonly contents: readonly AnalyzedBundleResource[]; } {
    const retainedPaths = new Set(contents.map(function (resource) {
        return resource.fileDescription.targetFilePath;
    }));
    const retainedPackages = new Map(
        Array.from(packagesByPath).filter(function ([ targetFilePath ]) {
            return retainedPaths.has(targetFilePath);
        })
    );
    const preservedReferencePaths = declarationTargetPaths(contents);
    const linkedBundleDependencies = recomputeDependencies(
        bundle.linkedBundleDependencies,
        retainedPackages,
        preservedReferencePaths
    );
    return {
        contents,
        externalDependencies: recomputeDependencies(
            bundle.externalDependencies,
            retainedPackages,
            preservedReferencePaths
        ),
        linkedBundleDependencies,
        substitutedInputFilePathsByPackageName: filterSubstitutedSourcePaths(
            bundle.substitutedInputFilePathsByPackageName,
            linkedBundleDependencies
        )
    };
}

export function recomputeDependencyMetadata(
    bundle: MetadataBundle,
    contents: readonly AnalyzedBundleResource[],
    sourceFileIndex: SourceFileByPath,
    retainContents: (resources: readonly AnalyzedBundleResource[]) => readonly AnalyzedBundleResource[]
): MetadataBundle & { readonly contents: readonly AnalyzedBundleResource[]; } {
    const packagesByPath = new Map<string, ReadonlyMap<string, ReadonlySet<string>>>();
    const recomputedContents = contents.map(function (resource) {
        const { targetFilePath } = resource.fileDescription;
        if (resource.isExplicitlyIncluded || resource.isGeneratedManifest) {
            packagesByPath.delete(targetFilePath);
            return resource;
        }
        const specifiers = survivingSpecifiersFor(resource, sourceFileIndex);
        packagesByPath.set(targetFilePath, referencedPackages(resource, specifiers));
        return recomputeDirectDependencies(resource, specifiers);
    });
    return metadataForRetainedResources(bundle, retainContents(recomputedContents), packagesByPath);
}
