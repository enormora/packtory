import { isDefined, pickBy } from 'remeda';
import { noPublication, publishedReleaseStatus } from '../bundle-emitter/publication-outcome.ts';
import type { BundleEmitter } from '../bundle-emitter/emitter.ts';
import type { BuildAndPublishOptions } from './map-configuration.ts';
import type { DetermineVersionAndPublishOptions, PublishDependencies } from './package-publication-options.ts';
import { type PreparedBuildResult, wasAlreadyPublished } from './package-publication.ts';

type PublishedTargetCheckResult = Awaited<ReturnType<BundleEmitter['verifyBundlePublishTarget']>>;

function publishTargetCheckOptions(
    result: PreparedBuildResult,
    buildOptions: BuildAndPublishOptions
): Parameters<BundleEmitter['verifyBundlePublishTarget']>[0] {
    return pickBy(
        {
            bundle: result.bundle,
            registrySettings: buildOptions.registrySettings,
            extraFiles: result.extraFiles.length === 0 ? undefined : result.extraFiles
        },
        isDefined
    );
}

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

    const publishedArtifacts = await dependencies.bundleEmitter.verifyBundlePublishTarget(
        publishTargetCheckOptions(result, options.buildOptions)
    );
    return publishedArtifacts.isJust ? finalizedAlreadyPublishedResult(result, publishedArtifacts) : result;
}
