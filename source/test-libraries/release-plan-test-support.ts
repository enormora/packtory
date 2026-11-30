import assert from 'node:assert';
import { Result } from 'true-myth';
import type { PreparedBuildResult } from '../packtory/package-publication.ts';
import type { partialFailureType } from '../packtory/operation-failures.ts';
import type {
    ReleasePlan,
    ReleasePlanFailure,
    ReleasePlanPackage,
    ReleasePlanResult
} from '../packtory/packtory-results.ts';
import type { ResolvedPackageForBuild } from '../packtory/resolved-package.ts';
import { createPlanReleaseAgainstLatestPublishedValidated } from '../packtory/packtory-release-plan.ts';
import { analyzedBundleResource } from './bundle-fixtures.ts';
import {
    buildResultFor,
    createReleaseTestDependencies,
    previousReleaseArtifactsFor,
    resolvedPackagesFor as sharedResolvedPackagesFor,
    validatedReleaseConfigurationFor,
    type ReleaseFileCollection,
    type ReleaseTestDependencies
} from './release-orchestrator-fixtures.ts';

type PackageProcessor = ReleaseTestDependencies['packageProcessor'];
type FileCollection = ReleaseFileCollection;
type ReleasePlanFileManager = ReleaseTestDependencies['fileManager'];
type ReleasePlanner = ReturnType<typeof createPlanReleaseAgainstLatestPublishedValidated>;
type ValidatedReleaseConfiguration = Parameters<ReleasePlanner>[0];
export type ReleasePackageResolver = Parameters<ReleasePlanner>[1];
type ReleasePlannerSpecification = {
    readonly packageNames: readonly string[];
    readonly buildResults?: readonly PreparedBuildResult[];
    readonly collectContents?: FileCollection;
    readonly currentGitHead?: string | undefined;
    readonly fileManager?: ReleasePlanFileManager | undefined;
    readonly packageProcessor?: PackageProcessor;
    readonly repositoryFolder?: string | undefined;
};
type ReleasePlanSpecification = {
    readonly packageNames: readonly string[];
    readonly buildResults: readonly PreparedBuildResult[];
    readonly collectContents: FileCollection;
    readonly bundleContents?: Readonly<Record<string, ResolvedPackageForBuild['analyzedBundle']['contents']>>;
    readonly currentGitHead?: string | undefined;
    readonly fileManager?: ReleasePlanFileManager | undefined;
    readonly repositoryFolder?: string | undefined;
};
export type ReleaseArtifactDescription = {
    readonly content: string;
    readonly filePath: string;
    readonly isExecutable: false;
};
type ReleasePlanPartialFailure = Extract<ReleasePlanFailure, { readonly type: typeof partialFailureType; }>;

export function createPlanner(input: ReleasePlannerSpecification): ReleasePlanner {
    return createPlanReleaseAgainstLatestPublishedValidated(createReleaseTestDependencies(input));
}

export async function resolvedPackagesFor(
    validated: ValidatedReleaseConfiguration,
    bundleContents: Readonly<Record<string, ResolvedPackageForBuild['analyzedBundle']['contents']>> = {}
): ReturnType<typeof sharedResolvedPackagesFor> {
    return sharedResolvedPackagesFor(validated, {
        bundleContents,
        defaultContents(packageName) {
            return [ analyzedBundleResource(`/source/${packageName}.js`, { targetFilePath: 'package/index.js' }) ];
        }
    });
}

export async function planFor(input: ReleasePlanSpecification): Promise<ReleasePlanResult> {
    const validated = validatedReleaseConfigurationFor(input.packageNames);
    const plan = createPlanner({
        packageNames: input.packageNames,
        buildResults: input.buildResults,
        collectContents: input.collectContents,
        currentGitHead: input.currentGitHead,
        fileManager: input.fileManager,
        repositoryFolder: input.repositoryFolder
    });

    return plan(validated, async function () {
        return Result.ok(
            await resolvedPackagesFor(validated, input.bundleContents)
        );
    });
}

export function publishedBuildResultFor(
    status: PreparedBuildResult['status'] = 'new-version'
): PreparedBuildResult {
    return buildResultFor({
        status,
        packageName: 'package-a',
        previousReleaseArtifacts: previousReleaseArtifactsFor({
            version: '1.0.0',
            publishedAt: new Date('2026-05-01T00:00:00.000Z'),
            files: [
                { filePath: 'package/index.js', content: 'old', isExecutable: false },
                { filePath: 'package/removed.js', content: 'removed', isExecutable: false }
            ]
        })
    });
}

export function expectPlan(result: ReleasePlanResult): ReleasePlan {
    if (result.isErr) {
        assert.fail(`Expected release plan, got ${result.error.type}`);
    }
    return result.value;
}

export function expectPartialFailure(result: ReleasePlanResult): ReleasePlanPartialFailure {
    if (result.isOk || result.error.type !== 'partial') {
        assert.fail('Expected a partial release-plan failure');
    }
    return result.error;
}

export function expectFirstPackage(result: ReleasePlanResult): ReleasePlanPackage {
    const [ packagePlan ] = expectPlan(result).packages;
    if (packagePlan === undefined) {
        assert.fail('Expected a package plan');
    }
    return packagePlan;
}
