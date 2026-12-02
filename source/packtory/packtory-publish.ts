import { Result } from 'true-myth';
import type { ValidConfigurationResult } from '../configuration/validation.ts';
import { determineVersionAndPublishAll, type PublishStageDependencies } from './stages/publish-stage.ts';
import { mapResolveFailureToPublishFailure } from './publish-failure-mapping.ts';
import { publicBuildAndPublishResult } from './package-publication.ts';
import {
    publishPartialFailure,
    type BuildAndPublishAllOptions,
    type PublishAllResult
} from './packtory-results.ts';
import type { ResolveReleasePackages } from './prepared-release.ts';

export function createRunBuildAndPublishValidated(
    dependencies: PublishStageDependencies
): (
    validated: ValidConfigurationResult,
    options: BuildAndPublishAllOptions,
    resolveAndLinkAllValidated: ResolveReleasePackages
) => Promise<PublishAllResult> {
    return async function runBuildAndPublishValidated(
        validated: ValidConfigurationResult,
        options: BuildAndPublishAllOptions,
        resolveAndLinkAllValidated: ResolveReleasePackages
    ): Promise<PublishAllResult> {
        const resolvedBundlesResult = await resolveAndLinkAllValidated(validated);
        if (resolvedBundlesResult.isErr) {
            return Result.err(mapResolveFailureToPublishFailure(
                resolvedBundlesResult.error,
                dependencies.progressBroadcaster.provider
            ));
        }

        const publishResult = await determineVersionAndPublishAll(
            dependencies,
            resolvedBundlesResult.value,
            options
        );
        if (publishResult.isErr) {
            return Result.err(publishPartialFailure(publishResult.error));
        }
        return Result.ok(publishResult.value.map(publicBuildAndPublishResult));
    };
}
