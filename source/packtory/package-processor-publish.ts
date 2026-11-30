import { isDefined, pickBy } from 'remeda';
import { noPublication, publishedToRegistry, publishedReleaseStatus } from '../bundle-emitter/publication-outcome.ts';
import type { PublishedPackageWithManifest } from '../published-package/published-package.ts';
import type { VersionTrigger } from '../progress/progress-broadcaster.ts';
import type { BuildAndPublishOptions } from './map-configuration.ts';
import { createVersionProviderContext } from './options/version-provider-context.ts';
import {
    determineBuildVersion,
    inferVersionTriggerWithoutBump,
    shouldIncreaseVersion
} from './options/version-trigger.ts';
import type {
    AnalyzedBundle,
    PublishDependencies,
    CurrentHeadPublishedVersion,
    CurrentVersion,
    DetermineVersionAndPublishOptions,
    SiblingPackage,
    VersionedBundleWithManifest
} from './package-publication-options.ts';
import {
    type ExtraFiles,
    type FinalizedBuildResult,
    type PreparedBuildResult,
    type PublishableBuildResult,
    wasAlreadyPublished
} from './package-publication.ts';
import { verifyPublishTarget } from './publish-target-preflight.ts';

type PublishedCheckResult = Awaited<ReturnType<PublishDependencies['bundleEmitter']['checkBundleAlreadyPublished']>>;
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
type CurrentHeadPublishAttempt = PreparedBuildResult | false | undefined;
type BuildVersionedBundleForVersionInput = {
    readonly dependencies: PublishDependencies;
    readonly analyzedBundle: AnalyzedBundle;
    readonly options: BuildAndPublishOptions;
    readonly version: string;
    readonly substitutionPublicModuleSourcePaths: ReadonlySet<string> | undefined;
};
type PreparedPublicationOptions = {
    readonly stage: boolean;
    readonly buildOptions: Pick<BuildAndPublishOptions, 'name' | 'publishSettings' | 'registrySettings'>;
};
type PublicationInput<TOptions = PreparedPublicationOptions> = {
    readonly dependencies: PublishDependencies;
    readonly options: TOptions;
    readonly result: PreparedBuildResult;
};
type PendingPublishInput = PublicationInput & { readonly result: PublishableBuildResult; };
type ConfirmedPublishInput = PendingPublishInput & {
    readonly candidate: Exclude<CurrentHeadPublishedVersion, undefined>;
    readonly published: PublishedCheckResult;
};
const unconfirmedPublishRecovery = Symbol('unconfirmedPublishRecovery');
type PublishRecoveryAttempt = FinalizedBuildResult | typeof unconfirmedPublishRecovery;
function siblingsFromOptions(buildOptions: BuildAndPublishOptions): readonly SiblingPackage[] {
    return [ ...buildOptions.bundleDependencies, ...buildOptions.bundlePeerDependencies ];
}

function publishDependencyBundlesFromOptions(
    buildOptions: BuildAndPublishOptions
): readonly PublishedPackageWithManifest[] {
    return buildOptions.bundleDependencyClosure;
}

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

function checkAlreadyPublishedOptions(
    versionedBundle: VersionedBundleWithManifest,
    buildOptions: Pick<BuildAndPublishOptions, 'registrySettings'>,
    extraFiles: ExtraFiles
): Parameters<PublishDependencies['bundleEmitter']['checkBundleAlreadyPublished']>[0] {
    return pickBy(
        {
            bundle: versionedBundle,
            registrySettings: buildOptions.registrySettings,
            extraFiles: extraFiles.length === 0 ? undefined : extraFiles
        },
        isDefined
    );
}

async function checkBundleAlreadyPublished(
    dependencies: PublishDependencies,
    versionedBundle: VersionedBundleWithManifest,
    buildOptions: Pick<BuildAndPublishOptions, 'registrySettings'>,
    extraFiles: ExtraFiles
): Promise<PublishedCheckResult> {
    return dependencies.bundleEmitter.checkBundleAlreadyPublished(
        checkAlreadyPublishedOptions(versionedBundle, buildOptions, extraFiles)
    );
}

function isVerifiedFinalizedPublish(
    candidate: Exclude<CurrentHeadPublishedVersion, undefined>,
    result: PublishedCheckResult
): result is Extract<PublishedCheckResult, { readonly alreadyPublishedAsLatest: true; }> {
    if (!result.alreadyPublishedAsLatest) {
        return false;
    }
    return (
        result.previousReleaseArtifacts.value.version === candidate.version &&
        result.previousReleaseArtifacts.value.gitHead === candidate.gitHead
    );
}

function hasRecoveredPublishedVersion(
    candidate: CurrentHeadPublishedVersion,
    result: PublishableBuildResult
): candidate is Exclude<CurrentHeadPublishedVersion, undefined> {
    if (candidate === undefined) {
        return false;
    }
    return candidate.version === result.bundle.version;
}

function publishRequest(
    options: PreparedPublicationOptions,
    result: PublishableBuildResult
): Parameters<PublishDependencies['bundleEmitter']['publish']>[0] {
    return pickBy(
        {
            bundle: result.bundle,
            registrySettings: options.buildOptions.registrySettings,
            publishSettings: options.buildOptions.publishSettings,
            stage: options.stage,
            extraFiles: result.extraFiles.length === 0 ? undefined : result.extraFiles
        },
        isDefined
    );
}

async function findRecoveryCandidate(
    input: PublicationInput
): Promise<CurrentHeadPublishedVersion> {
    const { dependencies, options } = input;
    const lookup = {
        name: options.buildOptions.name,
        registrySettings: options.buildOptions.registrySettings
    };
    return dependencies.bundleEmitter.findCurrentHeadPublishedVersion(lookup);
}

function confirmPublishedPackage(input: ConfirmedPublishInput): FinalizedBuildResult | undefined {
    const { candidate, published, result } = input;
    if (!isVerifiedFinalizedPublish(candidate, published)) {
        return undefined;
    }
    return {
        ...result,
        publication: publishedToRegistry,
        previousReleaseArtifacts: published.previousReleaseArtifacts
    };
}

async function confirmPublishedPackageAfterFailure(
    input: PendingPublishInput
): Promise<FinalizedBuildResult | undefined> {
    const candidate = await findRecoveryCandidate(input);
    if (!hasRecoveredPublishedVersion(candidate, input.result)) {
        return undefined;
    }

    const published = await checkBundleAlreadyPublished(
        input.dependencies,
        input.result.bundle,
        input.options.buildOptions,
        input.result.extraFiles
    );

    return confirmPublishedPackage({ ...input, candidate, published });
}

async function recoverPublishedPackageAfterFailure(
    input: PendingPublishInput
): Promise<FinalizedBuildResult | undefined> {
    if (input.options.stage) {
        return undefined;
    }
    return confirmPublishedPackageAfterFailure(input);
}

function publishRecoveryAttempt(result: FinalizedBuildResult | undefined): PublishRecoveryAttempt {
    return result ?? unconfirmedPublishRecovery;
}

async function attemptPublishRecovery(input: PendingPublishInput): Promise<PublishRecoveryAttempt> {
    return publishRecoveryAttempt(await recoverPublishedPackageAfterFailure(input));
}

async function verifyPublishedArtifactSmokeGate(
    input: PublicationInput<DetermineVersionAndPublishOptions>
): Promise<void> {
    if (wasAlreadyPublished(input.result)) {
        return;
    }
    await input.dependencies.publishedArtifactSmokeGate.verify({
        analyzedBundle: input.options.analyzedBundle,
        bundle: input.result.bundle,
        extraFiles: input.result.extraFiles,
        dependencyBundles: publishDependencyBundlesFromOptions(input.options.buildOptions)
    });
}

async function verifyPreparedPublish(
    input: PublicationInput<DetermineVersionAndPublishOptions>
): Promise<PreparedBuildResult> {
    const targetVerified = await verifyPublishTarget(input.dependencies, input.options, input.result);
    await verifyPublishedArtifactSmokeGate({ ...input, result: targetVerified });
    return targetVerified;
}

async function publishPreparedResult(
    dependencies: PublishDependencies,
    options: PreparedPublicationOptions,
    result: PublishableBuildResult
): Promise<FinalizedBuildResult> {
    const publication = await dependencies.bundleEmitter.publish(publishRequest(options, result));
    return { ...result, publication };
}

async function publishPreparedResultOrRecover(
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
    ): Promise<PreparedBuildResult | undefined> {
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
            return verifyPreparedPublish({ dependencies, options, result: currentHeadPublishAttempt });
        }
        const currentVersion = await dependencies.bundleEmitter.determineCurrentVersion({
            name: options.analyzedBundle.name,
            registrySettings: options.buildOptions.registrySettings,
            stage: options.stage,
            versioning: options.buildOptions.versioning
        });
        if (currentHeadPublishAttempt === false) {
            return verifyPreparedPublish({
                dependencies,
                options,
                result: await buildPendingPublish(options, currentVersion)
            });
        }
        const result = await tryFinalizeCurrentProviderVersion(options, currentVersion) ??
            await buildPendingPublish(options, currentVersion);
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
