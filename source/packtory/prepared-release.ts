import { flat, hasAtLeast } from 'remeda';
import { Result } from 'true-myth';
import { ensureError } from '../common/error-normalization.ts';
import type { ValidConfigurationResult } from '../configuration/validation.ts';
import type { ResolveAndLinkFailure } from './packtory-results.ts';
import { mapResolvePartialFailure } from './partial-result.ts';
import type { PartialError } from './operation-failures.ts';
import type { NonEmptyPackageGenerations } from './scheduler.ts';
import type { ResolvedPackageSchedule } from './stages/package-analysis-stage.ts';
import {
    prepareReleasePackages,
    type PreparedReleasePackage,
    type PublishStageDependencies
} from './stages/publish-stage.ts';

type ReleasePackages<T> = readonly [T, ...T[]];
type ReleaseProjectionFailure<T> = PartialError<T> & { readonly type: 'partial'; };
type ResolutionFailure = Exclude<ResolveAndLinkFailure, { readonly type: 'partial'; }>;
type PreparationFailure = ReleaseProjectionFailure<never> | ResolutionFailure;
type PreparedPackageResult = PreparedReleasePackage['result'];
type PreparedPackageResolution = PreparedReleasePackage['resolvedPackage'];
type ProjectPackage<T> = (
    buildResult: PreparedPackageResult,
    resolvedPackage: PreparedPackageResolution
) => Promise<T> | T;

export type ResolveReleasePackages = (
    configuration: ValidConfigurationResult
) => Promise<Result<ResolvedPackageSchedule, ResolveAndLinkFailure>>;

type PreparedReleaseOperation<T> = (
    generations: NonEmptyPackageGenerations<PreparedReleasePackage>
) => Promise<Result<ReleasePackages<T>, PartialError<T>>>;

export type PreparedRelease = {
    readonly run: <T>(
        operation: PreparedReleaseOperation<T>
    ) => Promise<Result<ReleasePackages<T>, ReleaseProjectionFailure<T>>>;
    readonly project: <T>(
        projectPackage: ProjectPackage<T>
    ) => Promise<Result<ReleasePackages<T>, ReleaseProjectionFailure<T>>>;
};

async function projectFirstPackage<T>(
    entry: PreparedReleasePackage,
    projectPackage: ProjectPackage<T>
): Promise<Result<T, Error>> {
    try {
        return Result.ok(await projectPackage(entry.result, entry.resolvedPackage));
    } catch (error: unknown) {
        return Result.err(ensureError(error));
    }
}

type PackageProjections<T> = {
    readonly succeeded: readonly T[];
    readonly failures: readonly Error[];
};

async function projectRemainingPackages<T>(
    packages: readonly PreparedReleasePackage[],
    projectPackage: ProjectPackage<T>
): Promise<PackageProjections<T>> {
    const succeeded: T[] = [];
    const failures: Error[] = [];
    for (const entry of packages) {
        try {
            succeeded.push(await projectPackage(entry.result, entry.resolvedPackage));
        } catch (error: unknown) {
            failures.push(ensureError(error));
        }
    }
    return { succeeded, failures };
}

async function projectPackages<T>(
    [ first, ...remaining ]: ReleasePackages<PreparedReleasePackage>,
    projectPackage: ProjectPackage<T>
): Promise<Result<ReleasePackages<T>, PartialError<T>>> {
    const initial = await projectFirstPackage(first, projectPackage);
    const { succeeded, failures } = await projectRemainingPackages(remaining, projectPackage);
    if (initial.isErr) {
        return Result.err({ failures: [ initial.error, ...failures ], succeeded, skipped: [] });
    }
    const projected: ReleasePackages<T> = [ initial.value, ...succeeded ];
    return hasAtLeast(failures, 1)
        ? Result.err({ failures, succeeded: projected, skipped: [] })
        : Result.ok(projected);
}

function createPreparedRelease(
    preparation: Readonly<Awaited<ReturnType<typeof prepareReleasePackages>>>
): PreparedRelease {
    async function run<T>(
        operation: PreparedReleaseOperation<T>
    ): Promise<Result<ReleasePackages<T>, ReleaseProjectionFailure<T>>> {
        if (preparation.isOk) {
            const result = await operation(preparation.value);
            return result.mapErr(function (error) {
                return { type: 'partial', ...error } as const;
            });
        }

        const { succeededGenerations, skipped, failures } = preparation.error;
        if (!hasAtLeast(succeededGenerations, 1)) {
            return Result.err({ type: 'partial', succeeded: [], skipped, failures });
        }
        const result = await operation(succeededGenerations);
        const succeeded = result.isOk ? result.value : result.error.succeeded;
        return Result.err({ type: 'partial', succeeded, skipped, failures });
    }

    return {
        run,
        async project(projectPackage) {
            return run(async function (generations) {
                return projectPackages(flat(generations), projectPackage);
            });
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
