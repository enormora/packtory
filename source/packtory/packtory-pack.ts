import { Result } from 'true-myth';
import { map } from 'remeda';
import type { NonEmptyTuple } from 'type-fest';
import type { PackEmitter, PackFormat } from '../pack-emitter/pack-emitter.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import {
    prepareArtifact,
    type ArtifactDependencies,
    type BatchArtifactDependencies,
    type PreparedArtifact
} from './pack-artifact-preparation.ts';
import {
    preflightBatchOutputs,
    preflightSingleOutput,
    type BatchOutputTarget,
    type PackOutputDependencies
} from './pack-output-preflight.ts';
import type { InternalResolveAndLinkFailure } from './packtory-resolve.ts';
import { packPackageFailureType, type PackAllSuccess, type PackPackageFailure } from './packtory-results.ts';
import type { ResolvedPackage } from './resolved-package.ts';

export type PackOptions = {
    readonly packageName: string;
    readonly format: PackFormat;
    readonly outputPath: string;
    readonly version: string;
    readonly vendorDependencies: boolean;
};

export type PackAllOptions = {
    readonly outputPath: string;
    readonly version: string;
    readonly vendorDependencies: boolean;
};

export type InternalPackFailure = InternalResolveAndLinkFailure | PackPackageFailure;

type ResolveAndLinkAllValidated = (
    configuration: ValidConfigurationWithoutRegistryResult
) => Promise<Result<readonly ResolvedPackage[], InternalResolveAndLinkFailure>>;

type PackDependencies = PackOutputDependencies & Pick<ArtifactDependencies, 'versionManager'> & {
    readonly packEmitter: PackEmitter;
};

export type SinglePackagePackDependencies = ArtifactDependencies & PackDependencies;

export type BatchPackDependencies = BatchArtifactDependencies & PackDependencies;

type PreparedPackageArtifact = PreparedArtifact & {
    readonly outputPath: string;
};
async function emitPreparedArtifact(
    dependencies: PackDependencies,
    artifact: PreparedArtifact,
    options: PackOptions
): Promise<void> {
    await dependencies.packEmitter.pack({
        bundle: artifact.bundle,
        format: options.format,
        outputPath: options.outputPath,
        vendorEntries: artifact.vendorEntries,
        extraFiles: artifact.extraFiles
    });
}

function targetByPackageName(
    resolved: readonly ResolvedPackage[],
    packageName: string
): Result<ResolvedPackage, PackPackageFailure> {
    const target = resolved.find(function (resolvedPackage) {
        return resolvedPackage.resolveOptions.name === packageName;
    });
    if (target === undefined) {
        return Result.err({ type: packPackageFailureType.packageNotFound, packageName });
    }

    return Result.ok(target);
}

async function prepareSinglePackageArtifact(
    dependencies: SinglePackagePackDependencies,
    target: ResolvedPackage,
    resolved: readonly ResolvedPackage[],
    options: PackOptions
): Promise<Result<PreparedArtifact, PackPackageFailure>> {
    const outputPreflight = await preflightSingleOutput(dependencies, target, options);
    if (outputPreflight.isErr) {
        return Result.err(outputPreflight.error);
    }

    return prepareArtifact(dependencies, target, resolved, options);
}

async function packWithResolved(
    dependencies: SinglePackagePackDependencies,
    resolved: readonly ResolvedPackage[],
    options: PackOptions
): Promise<Result<undefined, InternalPackFailure>> {
    const targetResult = targetByPackageName(resolved, options.packageName);
    if (targetResult.isErr) {
        return Result.err(targetResult.error);
    }

    const preparedResult = await prepareSinglePackageArtifact(dependencies, targetResult.value, resolved, options);
    if (preparedResult.isErr) {
        return Result.err(preparedResult.error);
    }
    await emitPreparedArtifact(dependencies, preparedResult.value, options);
    return Result.ok(undefined);
}

async function prepareBatchArtifacts(
    dependencies: ArtifactDependencies,
    resolved: readonly ResolvedPackage[],
    targets: readonly BatchOutputTarget[],
    options: PackAllOptions
): Promise<Result<readonly PreparedPackageArtifact[], PackPackageFailure>> {
    const prepared: PreparedPackageArtifact[] = [];
    for (const outputTarget of targets) {
        const targetResult = targetByPackageName(resolved, outputTarget.packageName);
        if (targetResult.isErr) {
            return Result.err(targetResult.error);
        }

        const artifactResult = await prepareArtifact(dependencies, targetResult.value, resolved, {
            version: options.version,
            vendorDependencies: options.vendorDependencies
        });
        if (artifactResult.isErr) {
            return Result.err(artifactResult.error);
        }
        prepared.push({ ...artifactResult.value, outputPath: outputTarget.outputPath });
    }

    return Result.ok(prepared);
}

async function emitPreparedFolders(
    dependencies: PackDependencies,
    prepared: readonly PreparedPackageArtifact[]
): Promise<void> {
    for (const artifact of prepared) {
        await dependencies.packEmitter.pack({
            bundle: artifact.bundle,
            format: 'folder',
            outputPath: artifact.outputPath,
            vendorEntries: artifact.vendorEntries,
            extraFiles: artifact.extraFiles
        });
    }
}

async function packAllWithResolved(
    dependencies: BatchPackDependencies,
    resolved: readonly ResolvedPackage[],
    outputTargets: NonEmptyTuple<BatchOutputTarget>,
    options: PackAllOptions
): Promise<Result<PackAllSuccess, InternalPackFailure>> {
    const prepared = await prepareBatchArtifacts(
        {
            ...dependencies,
            vendorMaterializer: dependencies.vendorMaterializer.createSession()
        },
        resolved,
        outputTargets,
        options
    );
    if (prepared.isErr) {
        return Result.err(prepared.error);
    }

    await emitPreparedFolders(dependencies, prepared.value);
    return Result.ok({
        packageNames: map(outputTargets, function (outputTarget) {
            return outputTarget.packageName;
        })
    });
}

export function createRunPackValidated(
    dependencies: SinglePackagePackDependencies
): (
    validated: ValidConfigurationWithoutRegistryResult,
    options: PackOptions,
    resolveAndLinkAllValidated: ResolveAndLinkAllValidated
) => Promise<Result<undefined, InternalPackFailure>> {
    return async function runPackValidated(validated, options, resolveAndLinkAllValidated) {
        const resolveResult = await resolveAndLinkAllValidated(validated);
        if (resolveResult.isErr) {
            return Result.err(resolveResult.error);
        }
        return await packWithResolved(dependencies, resolveResult.value, options);
    };
}

export function createRunPackAllValidated(
    dependencies: BatchPackDependencies
): (
    validated: ValidConfigurationWithoutRegistryResult,
    options: PackAllOptions,
    resolveAndLinkAllValidated: ResolveAndLinkAllValidated
) => Promise<Result<PackAllSuccess, InternalPackFailure>> {
    return async function runPackAllValidated(validated, options, resolveAndLinkAllValidated) {
        const outputTargets = await preflightBatchOutputs(dependencies, validated, options);
        if (outputTargets.isErr) {
            return Result.err(outputTargets.error);
        }

        const resolveResult = await resolveAndLinkAllValidated(validated);
        if (resolveResult.isErr) {
            return Result.err(resolveResult.error);
        }
        return await packAllWithResolved(dependencies, resolveResult.value, outputTargets.value, options);
    };
}
