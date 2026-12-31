import type { ConfigurationIssues } from '../configuration/configuration-issues.ts';

type ConfigurationErrorType = 'configuration';
type PartialFailureType = 'partial';

export const configurationErrorType: ConfigurationErrorType = 'configuration';
export const partialFailureType: PartialFailureType = 'partial';

export type ConfigurationError = {
    readonly type: typeof configurationErrorType;
    readonly issues: ConfigurationIssues;
};

export function configurationError(issues: ConfigurationIssues): ConfigurationError {
    return { type: configurationErrorType, issues };
}

export type SkippedPackage = {
    readonly packageName: string;
    readonly reason: string;
};

export type PartialError<TResult> = {
    readonly succeeded: readonly TResult[];
    readonly failures: readonly [Error, ...(readonly Error[])];
    readonly skipped: readonly SkippedPackage[];
};
