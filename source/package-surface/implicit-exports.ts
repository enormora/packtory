import { buildImplicitRootExports } from './implicit-root-exports.ts';
import type { BoundImplicitSurface } from './manifest-surface.ts';
import { decorateWithPackageManifestExport } from './package-manifest-export.ts';
import type { BundleLike, ExportEntry } from './package-shape.ts';
import { collectSubstitutionExports } from './substitution-exports.ts';

type ImplicitExportsBundle = Pick<BundleLike, 'contents' | 'exportPackageManifest' | 'name' | 'roots'>;

export function buildImplicitExportsField(
    bundle: ImplicitExportsBundle,
    surface: BoundImplicitSurface,
    substitutionPublicModuleSourcePaths: ReadonlySet<string>
): Readonly<Record<string, ExportEntry>> {
    const merged: Record<string, ExportEntry> = {
        ...buildImplicitRootExports(bundle, surface),
        ...collectSubstitutionExports(bundle, substitutionPublicModuleSourcePaths)
    };
    return decorateWithPackageManifestExport(bundle, merged);
}
