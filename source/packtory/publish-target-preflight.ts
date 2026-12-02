import { publishedReleaseStatus } from '../bundle-emitter/publication-outcome.ts';
import type { DetermineVersionAndPublishOptions, PublishDependencies } from './package-publication-options.ts';
import type { AlreadyPublishedBuildResult, PublishableBuildResult } from './package-publication.ts';

export async function findPublishedTarget(
    dependencies: PublishDependencies,
    registrySettings: DetermineVersionAndPublishOptions['buildOptions']['registrySettings'],
    result: PublishableBuildResult
): Promise<AlreadyPublishedBuildResult | undefined> {
    const publishedArtifacts = await dependencies.bundleEmitter.verifyBundlePublishTarget({
        bundle: result.bundle,
        registrySettings,
        extraFiles: result.extraFiles
    });
    if (publishedArtifacts.isNothing) {
        return undefined;
    }
    return {
        ...result,
        status: publishedReleaseStatus.alreadyPublished,
        previousReleaseArtifacts: publishedArtifacts
    };
}
