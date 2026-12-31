import type { PublishDependencies, DetermineVersionAndPublishOptions } from '../package-publication-options.ts';
import {
    wasAlreadyPublished,
    type FinalizedBuildResult,
    type PreparedBuildResult,
    type PublishableBuildResult
} from '../package-publication.ts';
import { findPublishedTarget } from '../publish-target-preflight.ts';
import {
    unconfirmedPublishRecovery,
    attemptPublishRecovery,
    type PreparedPublicationOptions,
    type PublicationInput
} from './publish-recovery.ts';

export async function verifyPreparedPublish(
    input: PublicationInput<DetermineVersionAndPublishOptions>
): Promise<PreparedBuildResult> {
    const { dependencies, options, result } = input;
    if (wasAlreadyPublished(result)) {
        return result;
    }
    if (!options.stage) {
        const publishedTarget = await findPublishedTarget(dependencies, options.buildOptions.registrySettings, result);
        if (publishedTarget !== undefined) {
            return publishedTarget;
        }
    }
    await dependencies.publishedArtifactSmokeGate.verify({
        analyzedBundle: options.analyzedBundle,
        bundle: result.bundle,
        extraFiles: result.extraFiles,
        dependencyBundles: options.buildOptions.bundleDependencyClosure
    });
    return result;
}

async function publishPreparedResult(
    dependencies: PublishDependencies,
    options: PreparedPublicationOptions,
    result: PublishableBuildResult
): Promise<FinalizedBuildResult> {
    const publication = await dependencies.bundleEmitter.publish({
        bundle: result.bundle,
        registrySettings: options.buildOptions.registrySettings,
        publishSettings: options.buildOptions.publishSettings,
        stage: options.stage,
        extraFiles: result.extraFiles
    });
    return { ...result, publication };
}

export async function publishPreparedResultOrRecover(
    dependencies: PublishDependencies,
    options: PreparedPublicationOptions,
    result: PublishableBuildResult
): Promise<FinalizedBuildResult> {
    try {
        return await publishPreparedResult(dependencies, options, result);
    } catch (publishError: unknown) {
        const recovery = await attemptPublishRecovery({ dependencies, options, result });
        if (recovery !== unconfirmedPublishRecovery) {
            return recovery;
        }
        throw publishError;
    }
}
