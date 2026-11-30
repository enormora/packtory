import { hasAtLeast } from 'remeda';
import { Result } from 'true-myth';
import { ensureError } from '../common/error-normalization.ts';
import type { ValidConfigurationResult } from '../configuration/validation.ts';
import type { ResolveAndLinkFailure } from './packtory-results.ts';
import { mapResolvePartialFailure } from './partial-result.ts';
import type { PartialError } from './operation-failures.ts';
import type { PackageGenerations } from './scheduler.ts';
import type { ResolvedPackageSchedule } from './stages/package-analysis-stage.ts';
import {
    prepareReleasePackages,
    type PreparedReleasePackage,
    type PublishStageDependencies
} from './stages/publish-stage.ts';

type ReleaseProjectionFailure<T> = PartialError<T> & { readonly type: 'partial'; };
type ResolutionFailure = Exclude<ResolveAndLinkFailure, { readonly type: 'partial'; }>;
type PreparationFailure = ReleaseProjectionFailure<never> | ResolutionFailure;
type PreparedPackageResult = PreparedReleasePackage['result'];
type PreparedPackageResolution = PreparedReleasePackage['resolvedPackage'];

export type ResolveReleasePackages = (
    configuration: ValidConfigurationResult
) => Promise<Result<ResolvedPackageSchedule, ResolveAndLinkFailure>>;

export type PreparedRelease = {
    readonly packageGenerations: PackageGenerations<PreparedReleasePackage>;
    readonly finish: <T>(
        result: Result<readonly T[], PartialError<T>>
    ) => Result<readonly T[], ReleaseProjectionFailure<T>>;
    readonly project: <T>(
        projectPackage: (
            buildResult: PreparedPackageResult,
            resolvedPackage: PreparedPackageResolution
        ) => Promise<T> | T
    ) => Promise<Result<readonly T[], ReleaseProjectionFailure<T>>>;
};

async function projectPackages<T>(
    packages: readonly PreparedReleasePackage[],
    projectPackage: (buildResult: PreparedPackageResult, resolvedPackage: PreparedPackageResolution) => Promise<T> | T
): Promise<Result<readonly T[], PartialError<T>>> {
    const succeeded: T[] = [];
    const failures: Error[] = [];
    for (const entry of packages) {
        try {
            succeeded.push(await projectPackage(entry.result, entry.resolvedPackage));
        } catch (error: unknown) {
            failures.push(ensureError(error));
        }
    }
    return hasAtLeast(failures, 1) ? Result.err({ failures, succeeded, skipped: [] }) : Result.ok(succeeded);
}

function createPreparedRelease(
    preparation: Readonly<Awaited<ReturnType<typeof prepareReleasePackages>>>
): PreparedRelease {
    const packageGenerations = preparation.isOk ? preparation.value : preparation.error.succeededGenerations;
    function finish<T>(
        result: Result<readonly T[], PartialError<T>>
    ): Result<readonly T[], ReleaseProjectionFailure<T>> {
        if (preparation.isErr) {
            return Result.err({
                type: 'partial',
                succeeded: result.isOk ? result.value : result.error.succeeded,
                skipped: preparation.error.skipped,
                failures: preparation.error.failures
            });
        }
        return result.mapErr(function (error) {
            return { type: 'partial', ...error } as const;
        });
    }
    return {
        packageGenerations,
        finish,
        async project(projectPackage) {
            return finish(await projectPackages(packageGenerations.flat(), projectPackage));
        }
    };
}

export async function prepareRelease(
    dependencies: PublishStageDependencies,
    configuration: ValidConfigurationResult,
    resolve: ResolveReleasePackages
): Promise<Result<PreparedRelease, PreparationFailure>> {
    const resolved = await resolve(configuration);
    if (resolved.isErr) {
        return Result.err(
            resolved.error.type === 'partial' ? mapResolvePartialFailure<never>(resolved.error) : resolved.error
        );
    }
    const preparation = await prepareReleasePackages(dependencies, resolved.value, {
        stage: false,
        emitDoneEvents: true
    });
    return Result.ok(createPreparedRelease(preparation));
}
