import type { Except } from 'type-fest';
import type {
    ChangedReleaseClassification,
    ReleasePlanArtifacts,
    ReleasePlanPackage,
    ReleasePlanRegistryMetadata
} from '../packtory/packtory-results.ts';

type ReleasePlanArtifactOverrides = {
    readonly artifactState: 'first-publish';
    readonly latestRegistryMetadata?: never;
    readonly releaseClassification?: never;
    readonly changedArtifactFiles?: readonly string[];
} | {
    readonly artifactState: 'unchanged';
    readonly latestRegistryMetadata?: ReleasePlanRegistryMetadata;
    readonly changedArtifactFiles?: never;
    readonly releaseClassification?: never;
} | {
    readonly artifactState?: 'changed';
    readonly latestRegistryMetadata?: ReleasePlanRegistryMetadata;
    readonly changedArtifactFiles?: readonly string[];
    readonly releaseClassification?: ChangedReleaseClassification;
};

type ReleasePlanMetadataOverrides = Partial<Except<ReleasePlanPackage, keyof ReleasePlanArtifacts>>;
export type ReleasePlanPackageOverrides = ReleasePlanArtifactOverrides & ReleasePlanMetadataOverrides;

type ChangedReleasePlanArtifacts = Extract<ReleasePlanArtifacts, { readonly artifactState: 'changed'; }>;

export function releasePlanArtifactsFixture(
    overrides: ReleasePlanArtifactOverrides,
    defaults: Pick<ChangedReleasePlanArtifacts, 'changedArtifactFiles' | 'latestRegistryMetadata'>
): ReleasePlanArtifacts {
    const changedArtifactFiles = overrides.changedArtifactFiles ?? defaults.changedArtifactFiles;
    if (overrides.artifactState === 'first-publish') {
        return {
            artifactState: 'first-publish',
            changed: true,
            releaseClassification: 'first-publish',
            previousVersion: undefined,
            previousGitHead: undefined,
            latestRegistryMetadata: undefined,
            changedArtifactFiles
        };
    }
    const latestRegistryMetadata = overrides.latestRegistryMetadata ?? defaults.latestRegistryMetadata;
    const previous = {
        previousVersion: latestRegistryMetadata.version,
        previousGitHead: latestRegistryMetadata.gitHead,
        latestRegistryMetadata
    };
    return overrides.artifactState === 'unchanged'
        ? {
            ...previous,
            artifactState: 'unchanged',
            changed: false,
            releaseClassification: 'unchanged',
            changedArtifactFiles: []
        }
        : {
            ...previous,
            artifactState: 'changed',
            changed: true,
            releaseClassification: overrides.releaseClassification ?? 'substantive',
            changedArtifactFiles
        };
}
