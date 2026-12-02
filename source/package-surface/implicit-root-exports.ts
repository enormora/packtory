import { rootEntryFile } from '../common/package-root.ts';
import { buildExportEntry, type BundleLike, type ExportEntry } from './package-shape.ts';
import type { BoundImplicitSurface } from './manifest-surface.ts';

type ImplicitRootBundle = Pick<BundleLike, 'roots'>;

export function buildImplicitRootExports(
    bundle: ImplicitRootBundle,
    surface: BoundImplicitSurface
): Record<string, ExportEntry> {
    const rootExports: Record<string, ExportEntry> = {
        '.': buildExportEntry(surface.defaultRoot)
    };

    for (const [ rootIdentifier, root ] of Object.entries(bundle.roots)) {
        if (rootIdentifier !== surface.defaultRootIdentifier) {
            rootExports[`./${rootEntryFile(root).targetFilePath}`] = buildExportEntry(root);
        }
    }

    return rootExports;
}
