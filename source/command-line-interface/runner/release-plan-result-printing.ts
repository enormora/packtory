import type { ReleasePlanPackage, ReleasePlanResult } from '../../packtory/packtory.ts';
import { configurationErrorType, partialFailureType } from '../../packtory/operation-failures.ts';
import { checksErrorType, type ReleasePlanFailure } from '../../packtory/packtory-results.ts';
import { formatTerminalErrorBullet, formatTerminalErrorTraceBullet } from './terminal-error-chain.ts';

type Logger = (message: string) => void;

function printIssueFailure(log: Logger, title: string, issues: readonly string[]): void {
    log(`${title}, there are ${issues.length} issue(s)\n\n- ${issues.join('\n- ')}`);
}

export function printReleasePlanFailure(log: Logger, error: ReleasePlanFailure, trace: boolean): void {
    if (error.type === configurationErrorType) {
        printIssueFailure(log, 'Configuration issues', error.issues);
        return;
    }
    if (error.type === checksErrorType) {
        printIssueFailure(log, 'Check issues', error.issues);
        return;
    }
    log(error.failures.map(trace ? formatTerminalErrorTraceBullet : formatTerminalErrorBullet).join('\n'));
}

export function collectReleasePlanPackages(result: ReleasePlanResult): readonly ReleasePlanPackage[] {
    if (result.isOk) {
        return result.value.packages;
    }
    if (result.error.type === partialFailureType) {
        return result.error.succeeded;
    }
    return [];
}
