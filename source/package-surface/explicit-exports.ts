import { decorateWithPackageManifestExport } from './package-manifest-export.ts';
import {
    buildExportEntry,
    toImportTarget,
    type BundleLike,
    type ExportEntry
} from './package-shape.ts';
import type { BoundExplicitSurface } from './manifest-surface.ts';

type ExplicitExportsBundle = Pick<BundleLike, 'exportPackageManifest'>;

function buildExplicitExportEntry(
    entry: NonNullable<BoundExplicitSurface['modules']>[number]
): readonly [string, ExportEntry] {
    return [ entry.export, buildExportEntry(entry.root) ];
}

function buildEntries(
    surface: BoundExplicitSurface
): readonly (readonly [string, ExportEntry])[] {
    const { modules, executables } = surface;
    if (modules !== undefined) {
        return modules.map(buildExplicitExportEntry);
    }

    const [ executableEntry ] = executables;
    const { declarationFile } = executableEntry.root;
    if (declarationFile === undefined) {
        return [];
    }

    return [ [ '.', { types: toImportTarget(declarationFile.targetFilePath) } ] ];
}

export function buildExplicitExportsField(
    bundle: ExplicitExportsBundle,
    surface: BoundExplicitSurface
): Readonly<Record<string, ExportEntry>> {
    return decorateWithPackageManifestExport(bundle, Object.fromEntries(buildEntries(surface)));
}
