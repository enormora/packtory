import { noPublication, publishedReleaseStatus } from '../bundle-emitter/publication-outcome.ts';
import type { BundleEmitter } from '../bundle-emitter/emitter.ts';
import type { DetermineVersionAndPublishOptions, PublishDependencies } from './package-publication-options.ts';
import { type PreparedBuildResult, wasAlreadyPublished } from './package-publication.ts';

type PublishedTargetCheckResult = Awaited<ReturnType<BundleEmitter['verifyBundlePublishTarget']>>;

function finalizedAlreadyPublishedResult(
    result: PreparedBuildResult,
    publishedArtifacts: Extract<PublishedTargetCheckResult, { readonly isJust: true; }>
): PreparedBuildResult {
    return {
        ...result,
        status: publishedReleaseStatus.alreadyPublished,
        publication: noPublication,
        previousReleaseArtifacts: publishedArtifacts
    };
}

export async function verifyPublishTarget(
    dependencies: PublishDependencies,
    options: DetermineVersionAndPublishOptions,
    result: PreparedBuildResult
): Promise<PreparedBuildResult> {
    if (options.stage || wasAlreadyPublished(result)) {
        return result;
    }

    const publishedArtifacts = await dependencies.bundleEmitter.verifyBundlePublishTarget({
        bundle: result.bundle,
        registrySettings: options.buildOptions.registrySettings,
        extraFiles: result.extraFiles
    });
    return publishedArtifacts.isJust ? finalizedAlreadyPublishedResult(result, publishedArtifacts) : result;
}
