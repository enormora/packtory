import type { ExportEntry, PackageManifestExportLike } from './package-shape.ts';

function packageManifestExportPath(): './package.json' {
    return './package.json';
}

export function decorateWithPackageManifestExport(
    bundle: PackageManifestExportLike,
    exportsField: Readonly<Record<string, ExportEntry>>
): Readonly<Record<string, ExportEntry>> {
    if (bundle.exportPackageManifest !== true) {
        return exportsField;
    }
    return { ...exportsField, [packageManifestExportPath()]: packageManifestExportPath() };
}
