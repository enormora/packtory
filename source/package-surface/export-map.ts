import { decorateWithPackageManifestExport } from './package-manifest-export.ts';
import { buildExplicitExportsField } from './explicit-exports.ts';
import { buildImplicitExportsField } from './implicit-exports.ts';
import type { ManifestSurface } from './manifest-surface.ts';
import { toImportTarget, type BundleLike, type ExportsField } from './package-shape.ts';

export function buildExportsField(
    bundle: Pick<BundleLike, 'contents' | 'exportPackageManifest' | 'name' | 'roots'>,
    surface: ManifestSurface,
    substitutionPublicModuleSourcePaths: ReadonlySet<string>
): ExportsField {
    if (surface.mode === 'files') {
        return decorateWithPackageManifestExport(
            bundle,
            Object.fromEntries(
                bundle.contents.map(function ({ fileDescription }) {
                    const target = toImportTarget(fileDescription.targetFilePath);
                    return [ target, target ] as const;
                })
            )
        );
    }
    return surface.mode === 'explicit'
        ? buildExplicitExportsField(bundle, surface)
        : buildImplicitExportsField(bundle, surface, substitutionPublicModuleSourcePaths);
}
