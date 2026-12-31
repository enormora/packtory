import { publishedToRegistry } from '../../bundle-emitter/publication-outcome.ts';
import type { BuildAndPublishOptions } from '../map-configuration.ts';
import type {
    PublishDependencies,
    CurrentHeadPublishedVersion,
    VersionedBundleWithManifest
} from '../package-publication-options.ts';
import type {
    ExtraFiles,
    FinalizedBuildResult,
    PreparedBuildResult,
    PublishableBuildResult
} from '../package-publication.ts';

export type PublishedCheckResult = Awaited<
    ReturnType<PublishDependencies['bundleEmitter']['checkBundleAlreadyPublished']>
>;

export type PreparedPublicationOptions = {
    readonly stage: boolean;
    readonly buildOptions: Pick<BuildAndPublishOptions, 'name' | 'publishSettings' | 'registrySettings'>;
};

export type PublicationInput<TOptions = PreparedPublicationOptions> = {
    readonly dependencies: PublishDependencies;
    readonly options: TOptions;
    readonly result: PreparedBuildResult;
};

type PendingPublishInput = PublicationInput & { readonly result: PublishableBuildResult; };

type ConfirmedPublishInput = PendingPublishInput & {
    readonly candidate: Exclude<CurrentHeadPublishedVersion, undefined>;
    readonly published: PublishedCheckResult;
};

export const unconfirmedPublishRecovery = Symbol('unconfirmedPublishRecovery');

type PublishRecoveryAttempt = FinalizedBuildResult | typeof unconfirmedPublishRecovery;

export async function checkBundleAlreadyPublished(
    dependencies: PublishDependencies,
    versionedBundle: VersionedBundleWithManifest,
    buildOptions: Pick<BuildAndPublishOptions, 'registrySettings'>,
    extraFiles: ExtraFiles
): Promise<PublishedCheckResult> {
    return dependencies.bundleEmitter.checkBundleAlreadyPublished({
        bundle: versionedBundle,
        registrySettings: buildOptions.registrySettings,
        extraFiles
    });
}

export function isVerifiedFinalizedPublish(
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

export async function attemptPublishRecovery(input: PendingPublishInput): Promise<PublishRecoveryAttempt> {
    return publishRecoveryAttempt(await recoverPublishedPackageAfterFailure(input));
}
