export type FailedReleaseCheck = {
    readonly address: string | undefined;
    readonly name: string;
    readonly reason: string;
};

function formatFailedReleaseCheck(check: FailedReleaseCheck): string {
    const address = check.address === undefined ? '' : ` (${check.address})`;
    return `- ${check.name}: ${check.reason}${address}`;
}

export function formatFailedReleaseChecks(
    pullRequestNumber: number,
    failedChecks: readonly FailedReleaseCheck[]
): string {
    return [
        `Release CI failed for release PR #${pullRequestNumber}:`,
        ...failedChecks.map(formatFailedReleaseCheck)
    ]
        .join('\n');
}
