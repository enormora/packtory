import {
    noPublication,
    publishedReleaseStatus
} from '../../bundle-emitter/publication-outcome.ts';
import type { VersionTrigger } from '../../progress/progress-broadcaster.ts';
import type { BuildAndPublishOptions } from '../map-configuration.ts';
import { createVersionProviderContext } from '../options/version-provider-context.ts';
import {
    determineBuildVersion,
    inferVersionTriggerWithoutBump,
    shouldIncreaseVersion
} from '../options/version-trigger.ts';
import {
    siblingsFromOptions,
    type AnalyzedBundle,
    type PublishDependencies,
    type CurrentVersion,
    type DetermineVersionAndPublishOptions,
    type VersionedBundleWithManifest
} from '../package-publication-options.ts';
import {
    type ExtraFiles,
    type FinalizedBuildResult,
    type AlreadyPublishedBuildResult,
    type PreparedBuildResult,
    wasAlreadyPublished
} from '../package-publication.ts';
import {
    checkBundleAlreadyPublished,
    isVerifiedFinalizedPublish,
    type PublishedCheckResult,
    type PreparedPublicationOptions
} from './publish-recovery.ts';
import { verifyPreparedPublish, publishPreparedResultOrRecover } from './prepared-publication.ts';

type VersionedBundleBuildContext = {
    readonly versionedBundle: VersionedBundleWithManifest;
    readonly currentVersion: CurrentVersion;
    readonly version: string;
};
type VersionDeterminedInput = {
    readonly options: BuildAndPublishOptions;
    readonly currentVersion: CurrentVersion;
    readonly chosenVersion: string;
    readonly trigger: VersionTrigger;
};
type CurrentHeadPublishAttempt = AlreadyPublishedBuildResult | false | undefined;
type BuildVersionedBundleForVersionInput = {
    readonly dependencies: PublishDependencies;
    readonly analyzedBundle: AnalyzedBundle;
    readonly options: BuildAndPublishOptions;
    readonly version: string;
    readonly substitutionPublicModuleSourcePaths: ReadonlySet<string> | undefined;
};

function buildVersionedBundleForVersion(input: BuildVersionedBundleForVersionInput): VersionedBundleWithManifest {
    const { dependencies, analyzedBundle, options, version, substitutionPublicModuleSourcePaths } = input;
    dependencies.progressBroadcaster.emit('building', { packageName: options.name, version });
    return dependencies.versionManager.addVersion({
        bundle: analyzedBundle,
        ...options,
        version,
        substitutionPublicModuleSourcePaths
    });
}

function emitVersionDetermined(dependencies: PublishDependencies, input: VersionDeterminedInput): void {
    if (!dependencies.progressBroadcaster.hasSubscribers('versionDetermined')) {
        return;
    }
    dependencies.progressBroadcaster.emit('versionDetermined', {
        packageName: input.options.name,
        previousVersion: input.currentVersion.isJust ? input.currentVersion.value : undefined,
        chosenVersion: input.chosenVersion,
        trigger: input.trigger
    });
}

async function generateExtraFiles(
    dependencies: PublishDependencies,
    versionedBundle: VersionedBundleWithManifest,
    buildOptions: BuildAndPublishOptions
): Promise<ExtraFiles> {
    const result = await dependencies.softwareBillOfMaterialsFileBuilder.generate(
        versionedBundle,
        siblingsFromOptions(buildOptions),
        buildOptions.publishSettings
    );
    return result ?? [];
}

async function tryFinalizePublishedCurrentHead(
    dependencies: PublishDependencies,
    options: DetermineVersionAndPublishOptions
): Promise<CurrentHeadPublishAttempt> {
    const candidate = options.stage
        ? undefined
        : await dependencies.bundleEmitter.findCurrentHeadPublishedVersion({
            name: options.buildOptions.name,
            registrySettings: options.buildOptions.registrySettings
        });
    if (candidate === undefined) {
        return undefined;
    }

    const versionedBundle = buildVersionedBundleForVersion({
        dependencies,
        analyzedBundle: options.analyzedBundle,
        options: options.buildOptions,
        version: candidate.version,
        substitutionPublicModuleSourcePaths: options.substitutionPublicModuleSourcePaths
    });
    const extraFiles = await generateExtraFiles(dependencies, versionedBundle, options.buildOptions);
    const alreadyPublished = await checkBundleAlreadyPublished(
        dependencies,
        versionedBundle,
        options.buildOptions,
        extraFiles
    );

    if (!isVerifiedFinalizedPublish(candidate, alreadyPublished)) {
        return false;
    }

    return {
        bundle: versionedBundle,
        status: publishedReleaseStatus.alreadyPublished,
        publication: noPublication,
        extraFiles,
        previousReleaseArtifacts: alreadyPublished.previousReleaseArtifacts
    };
}

export type PublishOperations = {
    readonly buildAndPublish: (options: DetermineVersionAndPublishOptions) => Promise<FinalizedBuildResult>;
    readonly publishPreparedPackage: (
        options: PreparedPublicationOptions,
        result: PreparedBuildResult
    ) => Promise<FinalizedBuildResult>;
    readonly tryBuildAndPublish: (options: DetermineVersionAndPublishOptions) => Promise<PreparedBuildResult>;
};

export function createPublishOperations(dependencies: PublishDependencies): PublishOperations {
    async function buildVersionedBundle(
        input: DetermineVersionAndPublishOptions,
        currentVersion: CurrentVersion
    ): Promise<VersionedBundleBuildContext> {
        const { analyzedBundle, buildOptions: options, stage, substitutionPublicModuleSourcePaths } = input;
        const version = await determineBuildVersion(
            currentVersion,
            options,
            await createVersionProviderContext(dependencies, analyzedBundle, options, stage)
        );
        const versionedBundle = buildVersionedBundleForVersion({
            dependencies,
            analyzedBundle,
            options,
            version,
            substitutionPublicModuleSourcePaths
        });
        return { versionedBundle, currentVersion, version };
    }

    function finalizeWithoutBump(
        buildContext: VersionedBundleBuildContext,
        options: BuildAndPublishOptions,
        result: PreparedBuildResult
    ): PreparedBuildResult {
        emitVersionDetermined(dependencies, {
            options,
            currentVersion: buildContext.currentVersion,
            chosenVersion: buildContext.versionedBundle.version,
            trigger: inferVersionTriggerWithoutBump(buildContext.currentVersion, options)
        });
        return result;
    }

    async function bumpVersion(
        buildContext: VersionedBundleBuildContext,
        options: BuildAndPublishOptions
    ): Promise<VersionedBundleWithManifest> {
        dependencies.progressBroadcaster.emit('rebuilding', {
            packageName: options.name,
            version: buildContext.version
        });
        const newVersionedBundle = dependencies.versionManager.increaseVersion(buildContext.versionedBundle);
        emitVersionDetermined(dependencies, {
            options,
            currentVersion: buildContext.currentVersion,
            chosenVersion: newVersionedBundle.version,
            trigger: 'auto-patch-bump'
        });
        return newVersionedBundle;
    }

    function tryFinalizeWithoutBump(
        buildContext: VersionedBundleBuildContext,
        options: BuildAndPublishOptions,
        alreadyPublished: PublishedCheckResult,
        extraFiles: ExtraFiles
    ): PreparedBuildResult | undefined {
        const builtPackage = { bundle: buildContext.versionedBundle, extraFiles, publication: noPublication };
        if (alreadyPublished.alreadyPublishedAsLatest) {
            return finalizeWithoutBump(buildContext, options, {
                ...builtPackage,
                status: publishedReleaseStatus.alreadyPublished,
                previousReleaseArtifacts: alreadyPublished.previousReleaseArtifacts
            });
        }
        if (!shouldIncreaseVersion(buildContext.currentVersion, options)) {
            return finalizeWithoutBump(buildContext, options, {
                ...builtPackage,
                status: buildContext.currentVersion.isJust
                    ? publishedReleaseStatus.newVersion
                    : publishedReleaseStatus.initialVersion,
                previousReleaseArtifacts: alreadyPublished.previousReleaseArtifacts
            });
        }
        return undefined;
    }

    async function tryFinalizeCurrentProviderVersion(
        options: DetermineVersionAndPublishOptions,
        currentVersion: CurrentVersion
    ): Promise<AlreadyPublishedBuildResult | undefined> {
        if (options.buildOptions.versioning.provideVersion === undefined || currentVersion.isNothing) {
            return undefined;
        }
        const versionedBundle = buildVersionedBundleForVersion({
            dependencies,
            analyzedBundle: options.analyzedBundle,
            options: options.buildOptions,
            version: currentVersion.value,
            substitutionPublicModuleSourcePaths: options.substitutionPublicModuleSourcePaths
        });
        const extraFiles = await generateExtraFiles(dependencies, versionedBundle, options.buildOptions);
        const alreadyPublished = await checkBundleAlreadyPublished(
            dependencies,
            versionedBundle,
            options.buildOptions,
            extraFiles
        );
        return alreadyPublished.alreadyPublishedAsLatest
            ? {
                bundle: versionedBundle,
                status: publishedReleaseStatus.alreadyPublished,
                publication: noPublication,
                extraFiles,
                previousReleaseArtifacts: alreadyPublished.previousReleaseArtifacts
            }
            : undefined;
    }

    async function buildPendingPublish(
        options: DetermineVersionAndPublishOptions,
        currentVersion: CurrentVersion
    ): Promise<PreparedBuildResult> {
        const buildContext = await buildVersionedBundle(options, currentVersion);
        const preBumpExtraFiles = await generateExtraFiles(
            dependencies,
            buildContext.versionedBundle,
            options.buildOptions
        );
        const alreadyPublished = await checkBundleAlreadyPublished(
            dependencies,
            buildContext.versionedBundle,
            options.buildOptions,
            preBumpExtraFiles
        );
        const finalizedWithoutBump = tryFinalizeWithoutBump(
            buildContext,
            options.buildOptions,
            alreadyPublished,
            preBumpExtraFiles
        );

        if (finalizedWithoutBump !== undefined) {
            return finalizedWithoutBump;
        }
        const newVersionedBundle = await bumpVersion(buildContext, options.buildOptions);
        const extraFiles = await generateExtraFiles(dependencies, newVersionedBundle, options.buildOptions);
        return {
            bundle: newVersionedBundle,
            status: buildContext.currentVersion.isJust
                ? publishedReleaseStatus.newVersion
                : publishedReleaseStatus.initialVersion,
            publication: noPublication,
            extraFiles,
            previousReleaseArtifacts: alreadyPublished.previousReleaseArtifacts
        };
    }

    async function tryBuildAndPublish(options: DetermineVersionAndPublishOptions): Promise<PreparedBuildResult> {
        const currentHeadPublishAttempt = await tryFinalizePublishedCurrentHead(dependencies, options);
        if (currentHeadPublishAttempt !== undefined && currentHeadPublishAttempt !== false) {
            return currentHeadPublishAttempt;
        }
        const currentVersion = await dependencies.bundleEmitter.determineCurrentVersion({
            name: options.analyzedBundle.name,
            registrySettings: options.buildOptions.registrySettings,
            stage: options.stage,
            versioning: options.buildOptions.versioning
        });
        const publishedProviderVersion = currentHeadPublishAttempt === false
            ? undefined
            : await tryFinalizeCurrentProviderVersion(options, currentVersion);
        if (publishedProviderVersion !== undefined) {
            return publishedProviderVersion;
        }
        const result = await buildPendingPublish(options, currentVersion);
        return verifyPreparedPublish({ dependencies, options, result });
    }

    async function publishPreparedPackage(
        options: PreparedPublicationOptions,
        result: PreparedBuildResult
    ): Promise<FinalizedBuildResult> {
        if (wasAlreadyPublished(result)) {
            return result;
        }

        dependencies.progressBroadcaster.emit('publishing', {
            packageName: options.buildOptions.name,
            version: result.bundle.version
        });
        return publishPreparedResultOrRecover(dependencies, options, result);
    }

    async function buildAndPublish(options: DetermineVersionAndPublishOptions): Promise<FinalizedBuildResult> {
        return publishPreparedPackage(options, await tryBuildAndPublish(options));
    }

    return { buildAndPublish, publishPreparedPackage, tryBuildAndPublish };
}
