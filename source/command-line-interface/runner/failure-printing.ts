import { match } from 'ts-pattern';
import { bold, dim, green, red } from 'yoctocolors';
import type { PublicationOutcome } from '../../bundle-emitter/publication-outcome.ts';
import { configurationErrorType, partialFailureType, type PartialError } from '../../packtory/operation-failures.ts';
import { checksErrorType, type PublishFailure } from '../../packtory/packtory-results.ts';
import type { PublicBuildAndPublishResult } from '../../packtory/package-publication.ts';
import { getErrorSymbol, getSuccessSymbol, getWarningSymbol } from './runner-symbols.ts';
import { formatTerminalErrorBullet, formatTerminalErrorTraceBullet } from './terminal-error-chain.ts';

type PublishPartialError = PartialError<PublicBuildAndPublishResult>;
type StagedResult = PublicBuildAndPublishResult & {
    readonly publication: Extract<PublicationOutcome, { readonly type: 'staged'; }>;
};
type Logger = (message: string) => void;
type ErrorFormatter = (error: Error) => string;
type DryRunFlags = {
    readonly noDryRun: boolean;
};
type PublishSuccessFlags = {
    readonly stage: boolean;
};

export function printDryRunNote(log: Logger, flags: DryRunFlags): void {
    if (flags.noDryRun) {
        return;
    }
    log(
        `${getWarningSymbol()} ${
            dim(
                ` Note: dry-run mode was enabled, so there was nothing really published; add the ${
                    bold(
                        '--no-dry-run'
                    )
                } flag to disable dry-run mode`
            )
        }`
    );
}

function formatStageReceipt(result: StagedResult): string {
    return `- ${result.bundle.name}@${result.bundle.version}: ${result.publication.stageIdentifier}`;
}

function isStagedResult(result: PublicBuildAndPublishResult): result is StagedResult {
    return result.publication.type === 'staged';
}

function selectStagedResults(results: readonly PublicBuildAndPublishResult[]): readonly StagedResult[] {
    return results.filter(isStagedResult);
}

function printStagedPackageList(log: Logger, results: readonly PublicBuildAndPublishResult[]): void {
    const stagedResults = selectStagedResults(results);
    if (stagedResults.length === 0) {
        return;
    }
    log([ 'Staged packages:', ...stagedResults.map(formatStageReceipt) ].join('\n'));
}

function printIssueSummary(log: Logger, title: string, issues: readonly string[]): void {
    const header = `${getErrorSymbol()} ${title}, there are ${issues.length} issue(s)`;
    log(`${header}\n\n- ${issues.join('\n- ')}`);
}

function formatStageSuccessSummary(results: readonly PublicBuildAndPublishResult[]): string {
    const stagedResults = selectStagedResults(results);
    if (stagedResults.length === 0) {
        return (
            `${getSuccessSymbol()} Success: no packages were staged; ` +
            `all ${results.length} package(s) were already up-to-date`
        );
    }

    const unchangedCount = results.length - stagedResults.length;
    const unchangedSuffix = unchangedCount === 0 ? '' : `; ${dim(String(unchangedCount))} already up-to-date`;
    return `${getSuccessSymbol()} Success: staged ${stagedResults.length} package(s)${unchangedSuffix}`;
}

function printPartialErrorSummary(
    log: Logger,
    error: PublishPartialError,
    stage: boolean,
    formatError: ErrorFormatter
): void {
    const total = error.succeeded.length + error.failures.length + error.skipped.length;
    const failureCount = red(String(error.failures.length));
    const successCount = green(String(error.succeeded.length));
    const summary = `${getErrorSymbol()} ${failureCount} from ${bold(String(total))} package(s) failed; ` +
        `${successCount} succeeded; ${error.skipped.length} skipped`;
    const details = error.failures.map(formatError);
    log([ summary, ...details ].join('\n'));
    if (stage) {
        printStagedPackageList(log, error.succeeded);
    }
}

export function printPublishFailure(log: Logger, error: PublishFailure, stage: boolean, trace: boolean): void {
    match(error)
        .with({ type: partialFailureType }, function (partialError) {
            const formatError = trace ? formatTerminalErrorTraceBullet : formatTerminalErrorBullet;
            printPartialErrorSummary(log, partialError, stage, formatError);
        })
        .otherwise(function (issueError) {
            const issueTitleByType = {
                [configurationErrorType]: 'The provided config is invalid',
                [checksErrorType]: 'Checks failed'
            } as const;
            printIssueSummary(log, issueTitleByType[issueError.type], issueError.issues);
        });
}

export function printSuccessSummary(
    log: Logger,
    results: readonly PublicBuildAndPublishResult[],
    flags: PublishSuccessFlags
): void {
    if (!flags.stage) {
        log(`${getSuccessSymbol()} Success: all ${results.length} package(s) have been published`);
        return;
    }

    log(formatStageSuccessSummary(results));
    printStagedPackageList(log, results);
}
