import { expect, test } from 'tstyche';
import type { BundleEmitter } from './emitter.ts';

type LatestReleaseCheck = Awaited<ReturnType<BundleEmitter['checkBundleAlreadyPublished']>>;
type MatchedRelease = Extract<LatestReleaseCheck, { readonly alreadyPublishedAsLatest: true; }>;
type MissingArtifacts = Extract<LatestReleaseCheck['previousReleaseArtifacts'], { readonly isNothing: true; }>;

test('matching the latest release requires its artifacts', function () {
    expect<MatchedRelease['previousReleaseArtifacts']['isJust']>().type.toBe<true>();
    expect<LatestReleaseCheck>().type.not.toBeAssignableFrom<{
        readonly alreadyPublishedAsLatest: true;
        readonly previousReleaseArtifacts: MissingArtifacts;
    }>();
});

test('a verified exact release is represented by its artifacts', function () {
    type ExactReleaseCheck = Awaited<ReturnType<BundleEmitter['verifyBundlePublishTarget']>>;
    expect<ExactReleaseCheck>().type.toBe<LatestReleaseCheck['previousReleaseArtifacts']>();
});
