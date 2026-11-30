import semver from 'semver';
import type { WorkspaceInspector } from '../report/inspectors/inspect-workspace.ts';
import { packageManifestFilePath } from '../common/package-layout.ts';
import type { ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import { packageRoots, type ManifestSurface } from '../package-surface/manifest-surface.ts';
import { inspectPackageManifestProvenance } from '../report/inspectors/inspect-package-manifest-provenance.ts';
import { buildPackageManifest } from './manifest/builder.ts';
import { serializePackageManifest } from './manifest/serialize.ts';
import {
    buildVersionedBundle,
    type BuildVersionedBundleOptions,
    type VersionedBundle,
    type VersionedBundleWithManifest
} from './versioned-bundle.ts';

export type VersionManagerDependencies = {
    readonly inspectWorkspace: WorkspaceInspector;
    readonly progressBroadcaster: ProgressBroadcastProvider;
};

export type VersionManager = {
    addVersion: (options: BuildVersionedBundleOptions) => VersionedBundleWithManifest;
    addVersionWithSurface: (options: BuildVersionedBundleOptions) => VersionedPackageWithSurface;
    increaseVersion: (bundle: VersionedBundle) => VersionedBundleWithManifest;
};

type VersionedPackageWithSurface = {
    readonly bundle: VersionedBundleWithManifest;
    readonly manifestSurface: ManifestSurface;
};

function toVersionedBundleWithManifest(versionedBundle: VersionedBundle): VersionedBundleWithManifest {
    const manifest = buildPackageManifest(versionedBundle);
    const packageManifestContent = serializePackageManifest(manifest);

    return {
        ...versionedBundle,
        packageManifest: manifest,
        manifestFile: {
            content: packageManifestContent,
            isExecutable: false,
            filePath: packageManifestFilePath
        }
    };
}

export function createVersionManager(dependencies: VersionManagerDependencies): VersionManager {
    const { progressBroadcaster } = dependencies;

    function capturePackage(bundle: VersionedBundleWithManifest): void {
        if (progressBroadcaster.hasSubscribers('packageCaptured')) {
            const { roots, manifestSurface } = packageRoots(bundle.rootLayout);
            const snapshot = dependencies.inspectWorkspace(
                { ...bundle, roots },
                {
                    surface: manifestSurface,
                    dependencies: bundle.dependencies,
                    peerDependencies: bundle.peerDependencies,
                    exports: JSON.stringify(bundle.exportsField),
                    executables: JSON.stringify(bundle.packageManifest.bin ?? {})
                }
            );
            progressBroadcaster.emit('packageCaptured', { packageName: bundle.name, snapshot });
        }
    }
    function addVersionWithSurface(options: BuildVersionedBundleOptions): VersionedPackageWithSurface {
        const { bundle, manifestSurface } = buildVersionedBundle(options);
        const materializedBundle = toVersionedBundleWithManifest(bundle);

        if (progressBroadcaster.hasSubscribers('packageManifestAssembled')) {
            progressBroadcaster.emit('packageManifestAssembled', {
                packageName: materializedBundle.name,
                fields: inspectPackageManifestProvenance(
                    materializedBundle.packageManifest,
                    options.mainPackageManifest,
                    options.additionalPackageManifestAttributes
                )
            });
        }

        capturePackage(materializedBundle);
        return { bundle: materializedBundle, manifestSurface };
    }
    return {
        addVersion(options) {
            return addVersionWithSurface(options).bundle;
        },
        addVersionWithSurface,

        increaseVersion(versionedBundle) {
            const newVersion = semver.inc(versionedBundle.version, 'patch');
            if (newVersion === null) {
                throw new Error('Failed to increase version');
            }

            const newVersionedBundle: VersionedBundle = {
                ...versionedBundle,
                version: newVersion
            };

            const materializedBundle = toVersionedBundleWithManifest(newVersionedBundle);
            capturePackage(materializedBundle);
            return materializedBundle;
        }
    };
}
