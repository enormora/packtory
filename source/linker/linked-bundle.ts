import type { DistributedOmit, Except } from 'type-fest';
import type { ExternalDependencies } from '../dependency-scanner/external-dependencies.ts';
import type { SourceMapTransformSequence } from '../source-transformation/text-edits.ts';
import type { TransferableFileDescription } from '../file-manager/file-description.ts';
import type { PackageSurface } from '../package-surface/surface.ts';
import type { BundleResource, ResolvedContent, RootFileDescription } from '../resource-resolver/resolved-bundle.ts';

type LeafMarker = { readonly isExplicitlyIncluded: true; } | { readonly isGeneratedManifest: true; };
type ResolvedLeaf = Extract<ResolvedContent, LeafMarker>;
type ResolvedDiscoveredFile = Exclude<ResolvedContent, LeafMarker>;
type LinkedLeafFile = Pick<BundleResource, 'fileDescription'> & { readonly isSubstituted: false; };
type LinkedLeafResource = DistributedOmit<ResolvedLeaf, 'fileDescription' | 'project'> & LinkedLeafFile;
export type LinkedDiscoveredResource = Except<ResolvedDiscoveredFile, 'moduleReferences' | 'project'> & {
    readonly moduleReferences: BundleResource['moduleReferences'];
    readonly isSubstituted: boolean;
};

export type LinkedBundleResource = LinkedDiscoveredResource | LinkedLeafResource;

export type LinkedBundle = {
    readonly name: string;
    readonly contents: readonly LinkedBundleResource[];
    readonly roots: Readonly<Record<string, RootFileDescription>>;
    readonly surface: PackageSurface;
    readonly exportPackageManifest?: true | undefined;
    readonly linkedBundleDependencies: ExternalDependencies;
    readonly substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>;
    readonly sourceMapTransformsByTargetPath: ReadonlyMap<string, SourceMapTransformSequence>;
    readonly externalDependencies: ExternalDependencies;
};

export type BundleSubstitutionSource = {
    readonly contents: readonly {
        readonly directDependencies: ReadonlySet<string>;
        readonly fileDescription: TransferableFileDescription;
    }[];
    readonly name: string;
    readonly roots: Readonly<Record<string, RootFileDescription>>;
    readonly surface: PackageSurface;
};
type BundleWithContents<TResource extends { readonly isSubstituted: boolean; }> = {
    readonly contents: readonly TResource[];
};

type Substituted<TResource> = TResource & { readonly isSubstituted: true; };

export function getSubstitutedResources<TResource extends { readonly isSubstituted: boolean; }>(
    bundle: BundleWithContents<TResource>
): readonly Substituted<TResource>[] {
    return bundle.contents.filter(function (resource): resource is Substituted<TResource> {
        return resource.isSubstituted;
    });
}
