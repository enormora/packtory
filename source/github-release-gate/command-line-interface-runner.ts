import type { FileManager } from '../file-manager/file-manager.ts';
import type { CurrentGitHeadReader } from '../git/current-git-head.ts';
import type { ReleaseAnalysisOutcome } from '../packtory/packtory-results.ts';
import { createGitHubReleaseGateApplicationProgrammingInterface } from './github-application-programming-interface.ts';
import { applyPacktoryReleasePolicy } from './release-policy.ts';
import { type GitHubReleaseGateDecision, evaluateGitHubReleaseGate } from './release-gate.ts';
import {
    createGitHubRepositoryContext,
    readGitHubReleaseGateRunnerConfiguration,
    type GitHubReleaseGateRunnerConfiguration
} from './runner-configuration.ts';

type StandardOutputWriter = (message: string) => void;
type DecisionOutput = {
    readonly fileManager: Pick<FileManager, 'writeFile'>;
    readonly githubOutputPath: string;
    readonly standardOutputWrite: StandardOutputWriter;
};

export type GitHubReleaseGateRunnerDependencies = {
    readonly analyzeReleaseAgainstLatestPublished: (configuration: unknown) => Promise<ReleaseAnalysisOutcome>;
    readonly fetch: typeof globalThis.fetch;
    readonly fileManager: Pick<FileManager, 'writeFile'>;
    readonly getEnvironmentVariable: (variableName: string) => string | undefined;
    readonly loadPacktoryConfiguration: () => Promise<unknown>;
    readonly now: () => Date;
    readonly readCurrentGitHead: CurrentGitHeadReader;
    readonly standardOutputWrite: StandardOutputWriter;
};

function formatReleaseAnalysisFailure(
    error: Readonly<Exclude<ReleaseAnalysisOutcome['result'], { readonly isOk: true; }>['error']>
): string {
    if (error.type === 'partial') {
        return error
            .failures
            .map(function (failure: Pick<Error, 'message'>) {
                return failure.message;
            })
            .join('\n');
    }

    return error.issues.join('\n');
}

function writeLogs(write: StandardOutputWriter, logs: readonly string[]): void {
    for (const line of logs) {
        write(line);
    }
}

function buildGitHubOutput(mainHeadHash: string, decision: GitHubReleaseGateDecision): string {
    return [
        `main_head_sha=${mainHeadHash}`,
        `should_publish=${decision.shouldPublish}`,
        `reason=${decision.reason}`
    ]
        .join('\n');
}

async function writeDecision(
    output: DecisionOutput,
    mainHeadHash: string,
    decision: GitHubReleaseGateDecision
): Promise<void> {
    writeLogs(output.standardOutputWrite, decision.logs);
    await output.fileManager.writeFile(output.githubOutputPath, `${buildGitHubOutput(mainHeadHash, decision)}\n`);
}

async function evaluatePacktoryPolicy(
    dependencies: Pick<
        GitHubReleaseGateRunnerDependencies,
        'analyzeReleaseAgainstLatestPublished' | 'loadPacktoryConfiguration'
    >,
    configuration: Readonly<GitHubReleaseGateRunnerConfiguration>,
    now: Date,
    timeGateDecision: GitHubReleaseGateDecision & { readonly shouldPublish: true; }
): Promise<GitHubReleaseGateDecision> {
    const packtoryConfiguration = await dependencies.loadPacktoryConfiguration();
    const releaseAnalysis = await dependencies.analyzeReleaseAgainstLatestPublished(packtoryConfiguration);
    if (releaseAnalysis.result.isErr) {
        throw new Error(formatReleaseAnalysisFailure(releaseAnalysis.result.error));
    }

    return applyPacktoryReleasePolicy({
        baseDecision: timeGateDecision,
        dependencyOnlyMinimumAgeDays: configuration.dependencyOnlyMinimumAgeDays,
        now,
        releaseAnalysis: releaseAnalysis.result.value
    });
}

async function loadGitHubTimeGateDecision(
    dependencies: Pick<GitHubReleaseGateRunnerDependencies, 'fetch' | 'now'>,
    configuration: Readonly<GitHubReleaseGateRunnerConfiguration>,
    checkedOutHeadHash: string
): Promise<{ readonly decision: GitHubReleaseGateDecision; readonly mainHeadHash: string; readonly now: Date; }> {
    const githubApplicationProgrammingInterface = createGitHubReleaseGateApplicationProgrammingInterface(
        dependencies.fetch,
        createGitHubRepositoryContext(configuration)
    );
    const mainHeadHash = await githubApplicationProgrammingInterface.getMainBranchHeadHash();
    const { defaultBranch } = configuration;
    if (checkedOutHeadHash !== mainHeadHash) {
        const mismatch = `Checked-out commit ${checkedOutHeadHash} differs from ${defaultBranch} HEAD ${mainHeadHash}.`;
        throw new Error(`${mismatch} Retry from ${defaultBranch}.`);
    }
    const mainContinuousIntegrationRunStatus = await githubApplicationProgrammingInterface
        .getMainContinuousIntegrationRunStatus(configuration.continuousIntegrationWorkflowFile, mainHeadHash);
    const pullRequestActivities = await githubApplicationProgrammingInterface.getOpenPullRequestActivities();
    const now = dependencies.now();

    return {
        mainHeadHash,
        now,
        decision: evaluateGitHubReleaseGate({
            continuousIntegrationWorkflowFile: configuration.continuousIntegrationWorkflowFile,
            mainBranch: defaultBranch,
            mainContinuousIntegrationRunStatus,
            mainHeadHash,
            maximumLatencyHours: configuration.maximumLatencyHours,
            now,
            pullRequestActivities,
            quietPeriodMinutes: configuration.quietPeriodMinutes
        })
    };
}

async function readCheckedOutHeadHash(
    dependencies: Pick<GitHubReleaseGateRunnerDependencies, 'getEnvironmentVariable' | 'readCurrentGitHead'>
): Promise<string> {
    const checkedOutHeadHash = await dependencies.readCurrentGitHead();
    if (checkedOutHeadHash === undefined) {
        throw new Error('Cannot read Git HEAD. Run the release gate from a repository checkout.');
    }

    const assertedHeadHash = dependencies.getEnvironmentVariable('CHECKED_OUT_HEAD_HASH');
    if (assertedHeadHash !== undefined && assertedHeadHash !== checkedOutHeadHash) {
        throw new Error(
            `CHECKED_OUT_HEAD_HASH ${assertedHeadHash} differs from checked-out commit ${checkedOutHeadHash}`
        );
    }

    return checkedOutHeadHash;
}

export async function runGitHubReleaseGate(dependencies: GitHubReleaseGateRunnerDependencies): Promise<void> {
    const configuration = readGitHubReleaseGateRunnerConfiguration(dependencies.getEnvironmentVariable);
    const checkedOutHeadHash = await readCheckedOutHeadHash(dependencies);
    const { decision: timeGateDecision, mainHeadHash, now } = await loadGitHubTimeGateDecision(
        dependencies,
        configuration,
        checkedOutHeadHash
    );

    if (!timeGateDecision.shouldPublish) {
        await writeDecision(
            {
                fileManager: dependencies.fileManager,
                githubOutputPath: configuration.githubOutputPath,
                standardOutputWrite: dependencies.standardOutputWrite
            },
            mainHeadHash,
            timeGateDecision
        );
        return;
    }

    const decision = await evaluatePacktoryPolicy(dependencies, configuration, now, {
        ...timeGateDecision,
        shouldPublish: true
    });

    await writeDecision(
        {
            fileManager: dependencies.fileManager,
            githubOutputPath: configuration.githubOutputPath,
            standardOutputWrite: dependencies.standardOutputWrite
        },
        mainHeadHash,
        decision
    );
}
