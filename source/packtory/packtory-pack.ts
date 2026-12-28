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
import { createPackWorkspace, type PackVersionManager, type PackWorkspace } from './pack-bundle-dependencies.ts';
import {
    packPackageFailureType,
    type InternalResolveAndLinkFailure,
    type PackAllSuccess,
    type PackPackageFailure
} from './packtory-results.ts';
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

type PackDependencies = PackOutputDependencies & {
    readonly versionManager: PackVersionManager;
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
    format: PackFormat,
    outputPath: string
): Promise<void> {
    await dependencies.packEmitter.pack({
        ...artifact,
        format,
        outputPath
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

async function selectPackTarget(
    dependencies: SinglePackagePackDependencies,
    resolved: readonly ResolvedPackage[],
    options: PackOptions
): Promise<Result<ResolvedPackage, PackPackageFailure>> {
    const targetResult = targetByPackageName(resolved, options.packageName);
    if (targetResult.isErr) {
        return targetResult;
    }

    const outputPreflight = await preflightSingleOutput(dependencies, targetResult.value, options);
    return outputPreflight.isErr ? Result.err(outputPreflight.error) : targetResult;
}

async function packWithResolved(
    dependencies: SinglePackagePackDependencies,
    resolved: readonly ResolvedPackage[],
    options: PackOptions
): Promise<Result<undefined, InternalPackFailure>> {
    const targetResult = await selectPackTarget(dependencies, resolved, options);
    if (targetResult.isErr) {
        return Result.err(targetResult.error);
    }

    const workspace = createPackWorkspace(dependencies.versionManager, resolved, options.version);
    const preparedResult = await prepareArtifact(
        dependencies,
        targetResult.value,
        workspace,
        options.vendorDependencies
    );
    if (preparedResult.isErr) {
        return Result.err(preparedResult.error);
    }
    await emitPreparedArtifact(dependencies, preparedResult.value, options.format, options.outputPath);
    return Result.ok(undefined);
}

async function prepareBatchArtifacts(
    dependencies: ArtifactDependencies,
    workspace: PackWorkspace,
    targets: readonly BatchOutputTarget[],
    options: PackAllOptions
): Promise<Result<readonly PreparedPackageArtifact[], PackPackageFailure>> {
    const prepared: PreparedPackageArtifact[] = [];
    for (const outputTarget of targets) {
        const targetResult = targetByPackageName(workspace.packages, outputTarget.packageName);
        if (targetResult.isErr) {
            return Result.err(targetResult.error);
        }

        const artifactResult = await prepareArtifact(
            dependencies,
            targetResult.value,
            workspace,
            options.vendorDependencies
        );
        if (artifactResult.isErr) {
            return Result.err(artifactResult.error);
        }
        prepared.push({ ...artifactResult.value, outputPath: outputTarget.outputPath });
    }

    return Result.ok(prepared);
}

async function packAllWithResolved(
    dependencies: BatchPackDependencies,
    resolved: readonly ResolvedPackage[],
    outputTargets: NonEmptyTuple<BatchOutputTarget>,
    options: PackAllOptions
): Promise<Result<PackAllSuccess, InternalPackFailure>> {
    const prepared = await prepareBatchArtifacts(
        { vendorMaterializer: dependencies.vendorMaterializer.createSession() },
        createPackWorkspace(dependencies.versionManager, resolved, options.version),
        outputTargets,
        options
    );
    if (prepared.isErr) {
        return Result.err(prepared.error);
    }

    for (const artifact of prepared.value) {
        await emitPreparedArtifact(dependencies, artifact, 'folder', artifact.outputPath);
    }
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
