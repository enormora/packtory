import { omit } from 'remeda';
import { serializePackageManifest } from '../version-manager/manifest/serialize.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';

export function slimManifestForVendoredArtifact(bundle: VersionedBundleWithManifest): VersionedBundleWithManifest {
    const packageManifest = omit(bundle.packageManifest, [ 'dependencies' ]);
    return {
        ...bundle,
        packageManifest,
        manifestFile: { ...bundle.manifestFile, content: serializePackageManifest(packageManifest) }
    };
}
