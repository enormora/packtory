import { map } from 'remeda';
import { Result } from 'true-myth';
import { isNonEmpty } from '../common/non-empty.ts';
import type { DependencyGenerations } from '../directed-graph/graph.ts';
import type { PartialError } from './operation-failures.ts';

export type PackageGeneration<T> = DependencyGenerations<T>[number];

export type FailedGeneration<TResult> = {
    readonly succeededGenerations: readonly [] | readonly [PackageGeneration<TResult>];
    readonly failures: PartialError<TResult>['failures'];
};

export type PackageSuccess<TResult, TOptions, TSelection> = {
    readonly selection: TSelection;
    readonly options: TOptions;
    readonly result: TResult;
};

export function toError(error: unknown): Error {
    if (error instanceof Error) {
        return error;
    }

    return new Error('Unknown error');
}

export function finalizedPackageResults<TResult, TOptions, TSelection>(
    succeeded: PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>>
): PackageGeneration<TResult> {
    return map(succeeded, function ({ result }) {
        return result;
    });
}

export function summarizeGenerationResults<TResult, TOptions, TSelection>(
    generation: PackageGeneration<PromiseSettledResult<PackageSuccess<TResult, TOptions, TSelection>>>
): Result<PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>>, FailedGeneration<TResult>> {
    const [ first ] = generation;
    const succeeded: PackageSuccess<TResult, TOptions, TSelection>[] = [];
    const failures: Error[] = [];
    generation.values().drop(1).forEach(function (settled) {
        if (settled.status === 'fulfilled') {
            succeeded.push(settled.value);
        } else {
            failures.push(toError(settled.reason));
        }
    });
    if (first.status === 'rejected') {
        return Result.err({
            succeededGenerations: isNonEmpty(succeeded) ? [ finalizedPackageResults(succeeded) ] : [],
            failures: [ toError(first.reason), ...failures ]
        });
    }

    const completed: PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>> = [
        first.value,
        ...succeeded
    ];
    if (isNonEmpty(failures)) {
        return Result.err({ succeededGenerations: [ finalizedPackageResults(completed) ], failures });
    }

    return Result.ok(completed);
}
