import type {
    DistributedOmit,
    Except,
    JsonValue as JavaScriptObjectNotationValue,
    PackageJson as PackageManifest,
    SetRequired
} from 'type-fest';
import type { AdditionalPackageManifestAttributes, MainPackageManifest } from '../configuration/package-manifest.ts';
import type { FileDescription, TransferableFileDescription } from '../file-manager/file-description.ts';
import type { LinkedBundleResource } from '../linker/linked-bundle.ts';
import type { ExecutableTargets } from '../package-surface/package-shape.ts';
import type { PackageSurface } from '../package-surface/surface.ts';
import type { ResolvedBundle, RootFileDescription } from '../resource-resolver/resolved-bundle.ts';

type PublishedImportsField = NonNullable<MainPackageManifest['imports']>;
type PublishedDependencyVersions = Readonly<Record<string, string>>;
type PublishedManifestFields = Readonly<
    SetRequired<
        Except<PackageManifest, 'bin' | 'dependencies' | 'imports' | 'optionalDependencies' | 'peerDependencies'>,
        'name' | 'version'
    >
>;
export type PublishedPackageManifest = PublishedManifestFields & {
    readonly bin?: ExecutableTargets;
    readonly dependencies?: PublishedDependencyVersions;
    readonly imports?: PublishedImportsField;
    readonly optionalDependencies?: JavaScriptObjectNotationValue;
    readonly peerDependencies?: PublishedDependencyVersions;
};
type PublishedPackageExportsField = NonNullable<PackageManifest['exports']>;
type PublishedSideEffectsField = readonly string[] | false | undefined;
type PublishedPackageContent = DistributedOmit<LinkedBundleResource, 'moduleReferences'>;

export type PublishedPackage = {
    readonly contents: readonly PublishedPackageContent[];
    readonly name: string;
    readonly roots: Readonly<Record<string, RootFileDescription>>;
    readonly rootLayout: ResolvedBundle['rootLayout'];
    readonly sideEffectsField: PublishedSideEffectsField;
    readonly surface: PackageSurface;
    readonly version: string;
    readonly dependencies: PublishedDependencyVersions;
    readonly peerDependencies: PublishedDependencyVersions;
    readonly importsField?: PublishedImportsField | undefined;
    readonly exportsField: PublishedPackageExportsField;
    readonly executableField?: ExecutableTargets | undefined;
    readonly additionalAttributes: AdditionalPackageManifestAttributes;
    readonly mainFile: FileDescription | TransferableFileDescription | undefined;
    readonly typesMainFile?: FileDescription | TransferableFileDescription | undefined;
    readonly packageType: 'module';
};

export type PublishedPackageWithManifest = PublishedPackage & {
    readonly manifestFile: FileDescription;
    readonly packageManifest: PublishedPackageManifest;
};

export type ArtifactSourcePackage = Pick<
    PublishedPackageWithManifest,
    'contents' | 'executableField' | 'manifestFile' | 'name'
>;

export type SoftwareBillOfMaterialsPackage = Pick<
    PublishedPackageWithManifest,
    'dependencies' | 'packageManifest' | 'peerDependencies'
>;
export type SoftwareBillOfMaterialsSiblingPackage = Pick<PublishedPackageWithManifest, 'name' | 'packageManifest'>;
export type ArtifactPublishPackage = Pick<
    PublishedPackageWithManifest,
    'contents' | 'executableField' | 'manifestFile' | 'name' | 'packageManifest'
>;

export function explicitExecutableTargetPaths(
    sourcePackage: Pick<ArtifactSourcePackage, 'executableField'>
): ReadonlySet<string> {
    if (sourcePackage.executableField === undefined) {
        return new Set<string>();
    }

    return new Set(
        Object.values(sourcePackage.executableField).map(function (target) {
            return target.slice('./'.length);
        })
    );
}
