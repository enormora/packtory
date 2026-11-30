import { pick } from 'remeda';
import type { BundleEmitter } from '../bundle-emitter/emitter.ts';
import type { PackagePublicationProgress, ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import type {
    SoftwareBillOfMaterialsFileBuilder
} from '../software-bill-of-materials/software-bill-of-materials-file.ts';
import type { VersionManager } from '../version-manager/manager.ts';
import {
    type noPublication,
    publishedReleaseStatus,
    type RegistryPublicationOutcome,
    type ReleasePublicationState
} from '../bundle-emitter/publication-outcome.ts';
import type { PublishedReleaseArtifacts } from '../bundle-emitter/fetch-published-artifacts.ts';
import type { PublishedArtifactSmokeGate } from './published-artifact-smoke-gate.ts';
import type { BuildAndPublishOptions } from './map-configuration.ts';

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

export type VersionedBundleWithManifest = Awaited<ReturnType<PublishDependencies['versionManager']['addVersion']>>;
export type CurrentVersion = Awaited<ReturnType<PublishDependencies['bundleEmitter']['determineCurrentVersion']>>;
type PublishedCheckResult = Awaited<
    ReturnType<PublishDependencies['bundleEmitter']['checkBundleAlreadyPublished']>
>;
export type CurrentHeadPublishedVersion = Awaited<
    ReturnType<PublishDependencies['bundleEmitter']['findCurrentHeadPublishedVersion']>
>;
type PreviousReleaseArtifacts = Readonly<PublishedCheckResult['previousReleaseArtifacts']>;
export type ExtraFiles = Exclude<
    Awaited<ReturnType<PublishDependencies['softwareBillOfMaterialsFileBuilder']['generate']>>,
    undefined
>;
export type SiblingPackage = Parameters<
    PublishDependencies['softwareBillOfMaterialsFileBuilder']['generate']
>[1][number];
export type AnalyzedBundle = Parameters<PublishDependencies['versionManager']['addVersion']>[0]['bundle'];

type BuiltPackage = {
    readonly bundle: VersionedBundleWithManifest;
    readonly extraFiles: ExtraFiles;
};

type AlreadyPublishedStatus = typeof publishedReleaseStatus.alreadyPublished;
type AlreadyPublishedState = Extract<ReleasePublicationState, { readonly status: AlreadyPublishedStatus; }>;
type AlreadyPublishedBuildResult = AlreadyPublishedState & BuiltPackage & {
    readonly previousReleaseArtifacts: Extract<PreviousReleaseArtifacts, { readonly isJust: true; }>;
};

type NewBuildResult = BuiltPackage & Exclude<ReleasePublicationState, AlreadyPublishedState> & {
    readonly previousReleaseArtifacts: PreviousReleaseArtifacts;
};

export type PublishableBuildResult = NewBuildResult & { readonly publication: typeof noPublication; };
export type PreparedBuildResult = AlreadyPublishedBuildResult | PublishableBuildResult;
type SentBuildResult = NewBuildResult & { readonly publication: RegistryPublicationOutcome; };
export type FinalizedBuildResult = AlreadyPublishedBuildResult | SentBuildResult;
export type BuildAndPublishResult = AlreadyPublishedBuildResult | NewBuildResult;

export type DetermineVersionAndPublishOptions = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly buildOptions: BuildAndPublishOptions;
    readonly stage: boolean;
    readonly substitutionPublicModuleSourcePaths?: ReadonlySet<string> | undefined;
};

export type ReleaseArtifactComparison = {
    readonly state: 'changed' | 'unchanged';
    readonly previous: PublishedReleaseArtifacts;
} | {
    readonly state: 'first-publish';
    readonly previous: undefined;
};

export function publicationProgressOf(buildResult: BuildAndPublishResult): PackagePublicationProgress {
    return {
        version: buildResult.bundle.packageManifest.version,
        ...pick(buildResult, [ 'status', 'publication' ])
    };
}

export function wasAlreadyPublished(buildResult: BuildAndPublishResult): buildResult is AlreadyPublishedBuildResult {
    return buildResult.status === publishedReleaseStatus.alreadyPublished;
}

export function releaseArtifactComparisonOf(buildResult: BuildAndPublishResult): ReleaseArtifactComparison {
    if (wasAlreadyPublished(buildResult)) {
        return { state: 'unchanged', previous: buildResult.previousReleaseArtifacts.value };
    }
    const { previousReleaseArtifacts } = buildResult;
    return previousReleaseArtifacts.isJust
        ? { state: 'changed', previous: previousReleaseArtifacts.value }
        : { state: 'first-publish', previous: undefined };
}
