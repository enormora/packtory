import type { BundleEmitter } from '../bundle-emitter/emitter.ts';
import type { AnalyzedBundle as SourceAnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { FileDescription } from '../file-manager/file-description.ts';
import type { ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import type { PublishedPackageWithManifest } from '../published-package/published-package.ts';
import type {
    SoftwareBillOfMaterialsFileBuilder
} from '../software-bill-of-materials/software-bill-of-materials-file.ts';
import type { VersionManager } from '../version-manager/manager.ts';
import type { VersionedBundleWithManifest as VersionedPackage } from '../version-manager/versioned-bundle.ts';
import type { BuildAndPublishOptions } from './map-configuration.ts';

export type PublishedArtifactSmokeGateInput = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly bundle: PublishedPackageWithManifest;
    readonly extraFiles: readonly FileDescription[];
    readonly dependencyBundles: readonly PublishedPackageWithManifest[];
};

export type PublishedArtifactSmokeGate = {
    readonly verify: (input: PublishedArtifactSmokeGateInput) => Promise<void>;
};

export type PublishDependencies = {
    readonly bundleEmitter: BundleEmitter;
    readonly fileManager: {
        readonly checkReadability: (fileOrFolderPath: string) => Promise<{ readonly isReadable: boolean; }>;
        readonly readFile: (filePath: string) => Promise<string>;
    };
    readonly progressBroadcaster: ProgressBroadcastProvider;
    readonly publishedArtifactSmokeGate: PublishedArtifactSmokeGate;
    readonly repositoryFolder: string;
    readonly softwareBillOfMaterialsFileBuilder: SoftwareBillOfMaterialsFileBuilder;
    readonly versionManager: Pick<VersionManager, 'addVersion' | 'increaseVersion'>;
};

export type CurrentVersion = Awaited<ReturnType<BundleEmitter['determineCurrentVersion']>>;
export type CurrentHeadPublishedVersion = Awaited<ReturnType<BundleEmitter['findCurrentHeadPublishedVersion']>>;
type SiblingPackage = Parameters<SoftwareBillOfMaterialsFileBuilder['generate']>[1][number];
export type AnalyzedBundle = SourceAnalyzedBundle;
export type VersionedBundleWithManifest = VersionedPackage;

export type DetermineVersionAndPublishOptions = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly buildOptions: BuildAndPublishOptions;
    readonly stage: boolean;
    readonly substitutionPublicModuleSourcePaths?: ReadonlySet<string> | undefined;
};

export function siblingsFromOptions(buildOptions: BuildAndPublishOptions): readonly SiblingPackage[] {
    return [ ...buildOptions.bundleDependencies, ...buildOptions.bundlePeerDependencies ];
}
