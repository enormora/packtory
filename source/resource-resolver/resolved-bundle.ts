import type { Project } from 'ts-morph';
import type {
    ArtifactModuleReference,
    ScannedArtifactReference
} from '../dependency-scanner/artifact-module-reference.ts';
import type { packageManifestFilePath } from '../common/package-layout.ts';
import type { PackageRoot, RootFile } from '../common/package-root.ts';
import type { ExternalDependencies } from '../dependency-scanner/external-dependencies.ts';
import type { TransferableFileDescription } from '../file-manager/file-description.ts';
import type { PackageSurface } from '../package-surface/surface.ts';

type BundleResourceIdentity = {
    readonly fileDescription: TransferableFileDescription;
    readonly isExplicitlyIncluded: boolean;
    readonly isGeneratedManifest?: true | undefined;
};

export type BundleResource = BundleResourceIdentity & {
    readonly directDependencies: ReadonlySet<string>;
    readonly moduleReferences: readonly ArtifactModuleReference[];
};

type DiscoveredResolvedContent = BundleResourceIdentity & {
    readonly directDependencies: ReadonlySet<string>;
    readonly moduleReferences: readonly ScannedArtifactReference[];
    readonly project?: Project | undefined;
    readonly isGeneratedManifest?: never;
    readonly isExplicitlyIncluded: false;
};

type ContentWithoutReferences = BundleResourceIdentity & {
    readonly project?: never;
    readonly directDependencies: ReadonlySet<never>;
    readonly moduleReferences: readonly [];
};

type AdditionalResolvedContent = ContentWithoutReferences & {
    readonly isGeneratedManifest?: never;
    readonly isExplicitlyIncluded: true;
};

type GeneratedManifestResolvedContent = ContentWithoutReferences & {
    readonly fileDescription: TransferableFileDescription & {
        readonly targetFilePath: typeof packageManifestFilePath;
        readonly isExecutable: false;
    };
    readonly isGeneratedManifest: true;
    readonly isExplicitlyIncluded: false;
};

export type ResolvedContent = AdditionalResolvedContent | DiscoveredResolvedContent | GeneratedManifestResolvedContent;

export type RootFileDescription = PackageRoot<TransferableFileDescription>;

export type ResolvedBundle = {
    readonly contents: readonly ResolvedContent[];
    readonly roots: Readonly<Record<string, RootFileDescription>>;
    readonly surface: PackageSurface;
    readonly name: string;
    readonly exportPackageManifest?: true | undefined;
    readonly externalDependencies: ExternalDependencies;
};

export function rootHasDeclarationFile<TFile extends RootFile>(
    root: PackageRoot<TFile>
): root is PackageRoot<TFile> & { readonly declarationFile: TFile; } {
    return root.declarationFile !== undefined;
}
