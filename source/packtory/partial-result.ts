import { map } from 'remeda';
import type { Result } from 'true-myth';
import { partialFailureType, type ConfigurationError, type PartialError } from './operation-failures.ts';
import type { PartialErrorResult } from './packtory-results.ts';
import type { CheckError } from './resolved-package.ts';

type PartialFailure<T> = PartialError<T> & { readonly type: typeof partialFailureType; };
type OutcomeFailure<T> = CheckError | ConfigurationError | PartialFailure<T>;

export type BatchOutcomeResult<T> = Result<readonly T[], OutcomeFailure<T>>;

export function succeededResultsFrom<T>(result: BatchOutcomeResult<T>): readonly T[] {
    if (result.isOk) {
        return result.value;
    }

    return result.error.type === partialFailureType ? result.error.succeeded : [];
}

export function partialFailureMessages<T>(error: PartialError<T>): readonly [string, ...(readonly string[])] {
    return map(error.failures, function (failure) {
        return failure.message;
    });
}

export function mapResolvePartialFailure<T>(error: PartialErrorResult): PartialFailure<T> {
    return {
        type: partialFailureType,
        succeeded: [],
        skipped: error.error.skipped,
        failures: error.error.failures
    };
}
