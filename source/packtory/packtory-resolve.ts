import { Result } from 'true-myth';
import type { AnalysisInputScope } from '../dependency-scanner/compiler-input-validator.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import {
    analyzePartialResolution,
    analyzeResolvedSchedule,
    completedPackageAnalysis,
    type PackageAnalysisDependencies,
    type ResolvedPackageSchedule
} from './stages/package-analysis-stage.ts';
import { resolvePackages, type PackageResolutionDependencies } from './stages/package-resolution-stage.ts';
import { resolvePartialFailure, type PartialErrorResult } from './packtory-results.ts';
import { buildChecksResult, type CheckEvaluationDependencies } from './resolved-package-checks.ts';
import {
    publicResolvedPackages,
    type CheckError,
    type PublicResolvedPackage,
    type ResolvedPackageForBuild
} from './resolved-package.ts';

export type InternalResolveAndLinkFailure = CheckError | PartialErrorResult;

type ResolveDependencies = PackageAnalysisDependencies & PackageResolutionDependencies;
type AnalysisInputDependencies = { readonly withAnalysisInputs: AnalysisInputScope; };
export type CheckDependencies = AnalysisInputDependencies & CheckEvaluationDependencies & ResolveDependencies;

export function createResolveAndLinkAllValidated(
    dependencies: CheckDependencies
): (
    configuration: ValidConfigurationWithoutRegistryResult
) => Promise<Result<ResolvedPackageSchedule, InternalResolveAndLinkFailure>> {
    async function resolveAndLinkAllValidated(
        configuration: ValidConfigurationWithoutRegistryResult
    ): Promise<Result<ResolvedPackageSchedule, InternalResolveAndLinkFailure>> {
        const runResult = await resolvePackages(dependencies, configuration);
        if (runResult.isErr) {
            const succeeded = await analyzePartialResolution(dependencies, runResult.error.succeededGenerations);
            return Result.err(resolvePartialFailure({
                succeeded: succeeded.flat(),
                skipped: runResult.error.skipped,
                failures: runResult.error.failures
            }));
        }

        const resolvedSchedule = await analyzeResolvedSchedule(dependencies, runResult.value);
        const checked = await buildChecksResult(
            dependencies,
            configuration,
            completedPackageAnalysis(resolvedSchedule).generations.flat()
        );
        return checked.map(function () {
            return resolvedSchedule;
        });
    }
    return async function (configuration) {
        return dependencies.withAnalysisInputs(async function () {
            return resolveAndLinkAllValidated(configuration);
        });
    };
}

export function createFlatPackageResolver(
    resolve: ReturnType<typeof createResolveAndLinkAllValidated>
): (
    configuration: ValidConfigurationWithoutRegistryResult
) => Promise<Result<readonly ResolvedPackageForBuild[], InternalResolveAndLinkFailure>> {
    return async function (configuration) {
        const resolved = await resolve(configuration);
        return resolved.map(function (schedule) {
            const { generations } = completedPackageAnalysis(schedule);
            return generations.flat();
        });
    };
}

export async function resolvePublicPackages(
    resolve: ReturnType<typeof createResolveAndLinkAllValidated>,
    configuration: ValidConfigurationWithoutRegistryResult
): Promise<Result<readonly PublicResolvedPackage[], InternalResolveAndLinkFailure>> {
    const resolved = await resolve(configuration);
    return resolved.map(function (schedule) {
        const { generations } = completedPackageAnalysis(schedule);
        return publicResolvedPackages(generations.flat());
    });
}
