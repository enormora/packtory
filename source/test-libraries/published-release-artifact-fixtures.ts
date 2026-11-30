import assert from 'node:assert';
import { Maybe } from 'true-myth';
import type { PublishedReleaseArtifacts } from '../bundle-emitter/fetch-published-artifacts.ts';
import type { BuildAndPublishResult } from '../packtory/package-publication.ts';

type AlreadyPublishedBuild = Extract<BuildAndPublishResult, { readonly status: 'already-published'; }>;

export function publishedReleaseArtifactsFixture(
    artifacts: PublishedReleaseArtifacts
): AlreadyPublishedBuild['previousReleaseArtifacts'] {
    const previous = Maybe.just(artifacts);
    assert.ok(previous.isJust);
    return previous;
}

type PublicationState<TBuild extends BuildAndPublishResult> = Pick<
    TBuild,
    'previousReleaseArtifacts' | 'publication' | 'status'
>;

type AlreadyPublishedArtifacts = Pick<AlreadyPublishedBuild, 'previousReleaseArtifacts' | 'status'>;
type AlreadyPublishedOutcomeOverrides = Partial<Pick<AlreadyPublishedBuild, 'publication'>>;
type AlreadyPublishedOverrides = AlreadyPublishedArtifacts & AlreadyPublishedOutcomeOverrides;
type PublishableBuild = Exclude<BuildAndPublishResult, AlreadyPublishedBuild>;
export type PublicationFixtureOverrides = AlreadyPublishedOverrides | Partial<PublicationState<PublishableBuild>>;

export function publicationStateFixture(
    overrides: PublicationFixtureOverrides
): PublicationState<AlreadyPublishedBuild> | PublicationState<PublishableBuild> {
    if (overrides.status === 'already-published') {
        return {
            status: overrides.status,
            previousReleaseArtifacts: overrides.previousReleaseArtifacts,
            publication: { type: 'none' }
        };
    }
    return {
        status: overrides.status ?? 'new-version',
        previousReleaseArtifacts: overrides.previousReleaseArtifacts ?? Maybe.nothing(),
        publication: overrides.publication ?? { type: 'none' }
    };
}
