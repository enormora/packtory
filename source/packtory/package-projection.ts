import { flat } from 'remeda';
import { Result } from 'true-myth';
import { ensureError } from '../common/error-normalization.ts';
import { isNonEmpty } from '../common/non-empty.ts';
import type { PartialError } from './operation-failures.ts';
import type { NonEmptyPackageGenerations } from './scheduler.ts';
import type { PreparedReleasePackage } from './stages/publish-stage.ts';

export type ReleasePackages<T> = readonly [T, ...T[]];
type PreparedPackageResult = PreparedReleasePackage['result'];
type PreparedPackageResolution = PreparedReleasePackage['resolvedPackage'];
export type ProjectPackage<T> = (
    buildResult: PreparedPackageResult,
    resolvedPackage: PreparedPackageResolution
) => Promise<T> | T;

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

export async function projectPackages<T>(
    generations: NonEmptyPackageGenerations<PreparedReleasePackage>,
    projectPackage: ProjectPackage<T>
): Promise<Result<ReleasePackages<T>, PartialError<T>>> {
    const [ first, ...remaining ] = flat(generations);
    const initial = await projectFirstPackage(first, projectPackage);
    const { succeeded, failures } = await projectRemainingPackages(remaining, projectPackage);
    if (initial.isErr) {
        return Result.err({ failures: [ initial.error, ...failures ], succeeded, skipped: [] });
    }
    const projected: ReleasePackages<T> = [ initial.value, ...succeeded ];
    return isNonEmpty(failures)
        ? Result.err({ failures, succeeded: projected, skipped: [] })
        : Result.ok(projected);
}
