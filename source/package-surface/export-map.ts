import { decorateWithPackageManifestExport } from './package-manifest-export.ts';
import { buildExplicitExportsField } from './explicit-exports.ts';
import { buildImplicitExportsField } from './implicit-exports.ts';
import type { PackageRootLayout } from './manifest-surface.ts';
import { toImportTarget, type BundleLike, type ExportsField } from './package-shape.ts';

type ExportMapBundle = Pick<BundleLike, 'contents' | 'exportPackageManifest' | 'name'> & {
    readonly rootLayout: PackageRootLayout;
};

export function buildExportsField(
    bundle: ExportMapBundle,
    substitutionPublicModuleSourcePaths: ReadonlySet<string>
): ExportsField {
    const { manifestSurface: surface, roots } = bundle.rootLayout;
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
        : buildImplicitExportsField({ ...bundle, roots }, surface, substitutionPublicModuleSourcePaths);
}
