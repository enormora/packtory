import type { PackageJson as PackageManifest } from 'type-fest';
import type { PackageRoot } from '../common/package-root.ts';
import type { PackageSurface } from './surface.ts';

export type RootFileDescription = PackageRoot<
    {
        readonly inputFilePath: string;
        readonly targetFilePath: string;
        readonly isExecutable: boolean;
        readonly content: string;
    },
    { readonly inputFilePath: string; readonly targetFilePath: string; }
>;

export type BundleLike = {
    readonly name: string;
    readonly exportPackageManifest?: true | undefined;
    readonly roots: Readonly<Record<string, RootFileDescription>>;
    readonly surface: PackageSurface;
    readonly contents: readonly {
        readonly fileDescription: { readonly inputFilePath: string; readonly targetFilePath: string; };
    }[];
};

export type ExplicitSurface = Extract<PackageSurface, { readonly mode: 'explicit'; }>;
export type ImplicitSurface = Extract<PackageSurface, { readonly mode: 'implicit'; }>;

export type ExportsField = NonNullable<PackageManifest['exports']>;
type ImportTarget = `./${string}`;
export type ExecutableTargets = Readonly<Record<string, ImportTarget>>;
export type ExecutableField = Readonly<Record<string, string>> | string;
type ImportExportEntry = {
    readonly import: ImportTarget;
    readonly types?: ImportTarget;
};
type DeclarationExportEntry = {
    readonly import?: never;
    readonly types: ImportTarget;
};
export type ExportEntry = DeclarationExportEntry | ImportExportEntry | ImportTarget;
export type PackageManifestExportLike = Pick<BundleLike, 'exportPackageManifest'>;

export function toImportTarget(targetFilePath: string): ImportTarget {
    return `./${targetFilePath}`;
}

export function buildImportExportEntry(
    importTarget: ImportTarget,
    declarationTargetFilePath: string | undefined
): ImportExportEntry {
    return declarationTargetFilePath === undefined
        ? { import: importTarget }
        : { import: importTarget, types: toImportTarget(declarationTargetFilePath) };
}

export function buildExportEntry(root: RootFileDescription): ExportEntry {
    if (root.json !== undefined) {
        return toImportTarget(root.json.targetFilePath);
    }
    if (root.javaScript === undefined) {
        return { types: toImportTarget(root.declarationFile.targetFilePath) };
    }
    return buildImportExportEntry(toImportTarget(root.javaScript.targetFilePath), root.declarationFile?.targetFilePath);
}
