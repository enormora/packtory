import type { Result } from 'true-myth';
import type { ArtifactsBuilder } from '../../artifacts/artifacts-builder.ts';
import type { PackageReleaseDiff } from '../../report/release-diff/file-set-diff.ts';
import type { PartialError } from '../operation-failures.ts';
import {
    flattenScheduledResult,
    type NonEmptyPackageGenerations,
    type Scheduler as PacktoryScheduler
} from '../scheduler.ts';
import { comparePreparedRelease } from './package-release-diff.ts';
import type { PreparedReleasePackage } from './publish-stage.ts';

export type ReleaseDiffStageDependencies = {
    readonly artifactsBuilder: Pick<ArtifactsBuilder, 'collectContents'>;
    readonly scheduler: Pick<PacktoryScheduler, 'runIndependentSchedule'>;
};

export type ReleaseDiffStageResult = Result<readonly PackageReleaseDiff[], PartialError<PackageReleaseDiff>>;

export async function runReleaseDiffStage(
    dependencies: ReleaseDiffStageDependencies,
    preparedGenerations: NonEmptyPackageGenerations<PreparedReleasePackage>
): Promise<ReleaseDiffStageResult> {
    const scheduled = await dependencies.scheduler.runIndependentSchedule({
        packageGenerations: preparedGenerations,
        packageName({ resolvedPackage }) {
            return resolvedPackage.packagePlan.packageConfiguration.name;
        },
        async execute({ resolvedPackage, result }) {
            return comparePreparedRelease(
                dependencies.artifactsBuilder,
                resolvedPackage.packagePlan.packageConfiguration.name,
                result
            );
        }
    });
    return flattenScheduledResult(scheduled);
}
