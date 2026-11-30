import { Result } from 'true-myth';
import type { ArtifactsBuilder } from '../artifacts/artifacts-builder.ts';
import type { ValidConfigurationResult } from '../configuration/validation.ts';
import type { ReleaseAnalysisResult } from './packtory-results.ts';
import { prepareRelease, type ResolveReleasePackages } from './prepared-release.ts';
import { classifyPackageRelease, summarizeReleaseAnalysis } from './release-analysis.ts';
import type { PublishStageDependencies } from './stages/publish-stage.ts';

export type ReleaseAnalysisOrchestratorDependencies = PublishStageDependencies & {
    readonly artifactsBuilder: Pick<ArtifactsBuilder, 'collectContents'>;
};

export function createAnalyzeReleaseAgainstLatestPublishedValidated(
    dependencies: ReleaseAnalysisOrchestratorDependencies
): (
    validated: ValidConfigurationResult,
    resolveAndLinkAllValidated: ResolveReleasePackages
) => Promise<ReleaseAnalysisResult> {
    return async function analyzeReleaseAgainstLatestPublishedValidated(validated, resolveAndLinkAllValidated) {
        const prepared = await prepareRelease(dependencies, validated, resolveAndLinkAllValidated);
        if (prepared.isErr) {
            return Result.err(prepared.error);
        }
        const analysis = await prepared.value.project(function (buildResult) {
            return classifyPackageRelease(buildResult, dependencies.artifactsBuilder);
        });
        return analysis.map(summarizeReleaseAnalysis);
    };
}
