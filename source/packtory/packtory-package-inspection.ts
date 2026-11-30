import { Result } from 'true-myth';
import type { ValidConfigurationWithoutRegistryResult } from '../configuration/validation.ts';
import type { LinkedBundle } from '../linker/linked-bundle.ts';
import {
    analyzeLinkedPackages,
    analyzePartialResolution,
    type PackageAnalysisDependencies
} from './stages/package-analysis-stage.ts';
import {
    completedPackageResolution,
    resolvePackages,
    type PackageResolutionDependencies
} from './stages/package-resolution-stage.ts';
import {
    packPackageFailureType,
    resolvePartialFailure,
    type PackPackageFailure,
    type PartialErrorResult
} from './packtory-results.ts';
import type { ResolvedPackage } from './resolved-package.ts';

type InspectionTarget = {
    readonly resolved: ResolvedPackage;
    readonly linkedBundle: LinkedBundle;
};

type PackageInspectionDependencies = PackageAnalysisDependencies & PackageResolutionDependencies;

async function resolvePackageForInspection(
    dependencies: PackageInspectionDependencies,
    validated: ValidConfigurationWithoutRegistryResult,
    packageName: string
): Promise<Result<InspectionTarget, PackPackageFailure | PartialErrorResult>> {
    const runResult = await resolvePackages(dependencies, validated);
    if (runResult.isErr) {
        const succeeded = await analyzePartialResolution(dependencies, runResult.error.succeededGenerations);
        return Result.err(resolvePartialFailure({
            succeeded: succeeded.flat(),
            skipped: runResult.error.skipped,
            failures: runResult.error.failures
        }));
    }

    const analyzedPackages = await analyzeLinkedPackages(
        dependencies,
        completedPackageResolution(runResult.value).generations
    );
    const target = analyzedPackages.flat().find(function (analyzedPackage) {
        return analyzedPackage.resolved.resolveOptions.name === packageName;
    });
    if (target === undefined) {
        return Result.err({ type: packPackageFailureType.packageNotFound, packageName });
    }
    return Result.ok(target);
}

export async function inspectResolvedPackageFor<TInspection>(
    dependencies: PackageInspectionDependencies,
    validated: ValidConfigurationWithoutRegistryResult,
    packageName: string,
    inspect: (target: ResolvedPackage, linkedBundle: LinkedBundle) => TInspection
): Promise<Result<TInspection, PackPackageFailure | PartialErrorResult>> {
    const target = await resolvePackageForInspection(dependencies, validated, packageName);
    if (target.isErr) {
        return Result.err(target.error);
    }

    return Result.ok(inspect(target.value.resolved, target.value.linkedBundle));
}
