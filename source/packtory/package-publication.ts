import { pick } from 'remeda';
import type { DistributedOmit } from 'type-fest';
import type { FileDescription } from '../file-manager/file-description.ts';
import { exposeDeclaredRoots, type BundleWithDeclaredRoots } from '../package-surface/declared-package-roots.ts';
import type { PackagePublicationProgress } from '../progress/progress-broadcaster.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import {
    type noPublication,
    publishedReleaseStatus,
    type RegistryPublicationOutcome,
    type ReleasePublicationState
} from '../bundle-emitter/publication-outcome.ts';
import type {
    PreviousReleaseArtifacts as FetchedReleaseArtifacts,
    PublishedReleaseArtifacts
} from '../bundle-emitter/fetch-published-artifacts.ts';

type PreviousReleaseArtifacts = Readonly<FetchedReleaseArtifacts>;
export type ExtraFiles = readonly FileDescription[];

type BuiltPackage = {
    readonly bundle: VersionedBundleWithManifest;
    readonly extraFiles: ExtraFiles;
};

type AlreadyPublishedStatus = typeof publishedReleaseStatus.alreadyPublished;
type AlreadyPublishedState = Extract<ReleasePublicationState, { readonly status: AlreadyPublishedStatus; }>;
export type AlreadyPublishedBuildResult = AlreadyPublishedState & BuiltPackage & {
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

export type PublicBuildAndPublishResult = DistributedOmit<BuildAndPublishResult, 'bundle'> & {
    readonly bundle: BundleWithDeclaredRoots<VersionedBundleWithManifest>;
};

export function publicBuildAndPublishResult(result: BuildAndPublishResult): PublicBuildAndPublishResult {
    return { ...result, bundle: exposeDeclaredRoots(result.bundle) };
}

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
