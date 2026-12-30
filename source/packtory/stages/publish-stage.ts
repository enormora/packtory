import { Result } from 'true-myth';
import type { ValidConfigurationResult } from '../../configuration/validation.ts';
import { collectPublicModuleUsage } from '../../package-surface/public-module-usage.ts';
import { withFailureCapture } from '../../report/decorators.ts';
import {
    createBuildOptionsForPackage,
    type BuildAndPublishOptions,
    type VersionSourceResolver
} from '../map-configuration.ts';
import { publicationProgressOf, type BuildAndPublishResult, type PreparedBuildResult } from '../package-publication.ts';
import type { PackageProcessor } from '../package-processing/package-processor.ts';
import type { BuildAndPublishAllOptions, ProgressBroadcaster } from '../packtory-results.ts';
import {
    flattenScheduledResult,
    type FlattenedScheduledResult,
    type CompletedScheduleResult,
    type NonEmptyPackageGenerations,
    type Scheduler as PacktoryScheduler
} from '../scheduler.ts';
import {
    completedPackageAnalysis,
    type AnalyzedSchedule,
    type ResolvedPackageSchedule
} from './package-analysis-stage.ts';

type ResolvedPackageForBuild = AnalyzedSchedule['generations'][number][number];

type PacktoryConfiguration = ValidConfigurationResult['packtoryConfiguration'];
type VersionedBundleWithManifest = BuildAndPublishResult['bundle'];
type PublishPreparation = {
    readonly resolvedPackage: ResolvedPackageForBuild;
    readonly buildOptions: BuildAndPublishOptions;
};

export type PreparedReleasePackage = {
    readonly result: PreparedBuildResult;
    readonly resolvedPackage: ResolvedPackageForBuild;
};

type PreparedPublish = PreparedReleasePackage & {
    readonly processorOptions: Parameters<PackageProcessor['publishPreparedPackage']>[0];
};
type PublishPreparedResultsInput = {
    readonly dependencies: PublishStageDependencies;
    readonly preparedPublishes: NonEmptyPackageGenerations<PreparedPublish>;
};

export type PublishStageDependencies = {
    readonly packageProcessor: PackageProcessor;
    readonly scheduler: PacktoryScheduler;
    readonly progressBroadcaster: ProgressBroadcaster;
    readonly repositoryFolder: string;
    readonly resolveVersionSource?: VersionSourceResolver | undefined;
};

export type PublishStageResult = FlattenedScheduledResult<BuildAndPublishResult>;

export async function prepareReleasePackages(
    dependencies: PublishStageDependencies,
    resolved: ResolvedPackageSchedule,
    options: ReleasePreparationOptions
): Promise<CompletedScheduleResult<PreparedPublish>> {
    const { stage, emitDoneEvents } = options;
    const { configuration, generations: resolvedGenerations } = completedPackageAnalysis(resolved);
    const publicModuleUsageByName = collectPublicModuleUsage(
        resolvedGenerations.flat().map(function (packageEntry) {
            return packageEntry.analyzedBundle;
        })
    );
    const buildOptionsFor = createBuildOptionsForPackage(
        configuration,
        dependencies.repositoryFolder,
        dependencies.resolveVersionSource
    );
    return dependencies.scheduler.runDependencySchedule<
        PreparedPublish,
        VersionedBundleWithManifest,
        PublishPreparation,
        PacktoryConfiguration,
        ResolvedPackageForBuild
    >({
        dependencyScope: 'closure',
        configuration,
        packageGenerations: resolvedGenerations,
        createOptions(context) {
            const buildOptions = buildOptionsFor(
                context.packagePlan.packageConfiguration,
                context.completedDependencies
            );
            return { resolvedPackage: context.entry, buildOptions };
        },
        execute: withFailureCapture(
            dependencies.progressBroadcaster.provider,
            'publish',
            async function (preparation: PublishPreparation) {
                const { resolvedPackage, buildOptions } = preparation;
                const processorOptions = {
                    analyzedBundle: resolvedPackage.analyzedBundle,
                    buildOptions,
                    stage,
                    substitutionPublicModuleSourcePaths: publicModuleUsageByName.get(buildOptions.name)
                };
                const result = await dependencies.packageProcessor.tryBuildAndPublish(processorOptions);
                return {
                    resolvedPackage,
                    processorOptions,
                    result
                };
            },
            function ({ buildOptions }) {
                return buildOptions.name;
            }
        ),
        selectNext(scheduledPackage) {
            return scheduledPackage.result.result.bundle;
        },
        emitScheduledEvents: false,
        createProgressEvent: emitDoneEvents
            ? function (event) {
                return publicationProgressOf(event.result.result);
            }
            : undefined
    });
}

type ReleasePreparationResult = CompletedScheduleResult<PreparedReleasePackage>;

function buildResult(entry: PreparedReleasePackage): BuildAndPublishResult {
    return entry.result;
}

function publishResultFromPreparation(prepared: ReleasePreparationResult): PublishStageResult {
    return flattenScheduledResult(prepared)
        .map(function ([ first, ...remaining ]): readonly [BuildAndPublishResult, ...BuildAndPublishResult[]] {
            return [ buildResult(first), ...remaining.map(buildResult) ];
        })
        .mapErr(function (error) {
            return { ...error, succeeded: error.succeeded.map(buildResult) };
        });
}

function publishResultFromPreparationFailure(
    error: Extract<CompletedScheduleResult<PreparedPublish>, { readonly isErr: true; }>['error'],
    progressBroadcaster: ProgressBroadcaster
): PublishStageResult {
    const skipped = error.succeededGenerations.flat().map(function (entry) {
        const skippedPackage = {
            packageName: entry.processorOptions.buildOptions.name,
            reason: 'Publishing stopped because package preparation failed'
        };
        progressBroadcaster.provider.emit('skipped', skippedPackage);
        return skippedPackage;
    });
    return Result.err({
        succeeded: [],
        skipped: [ ...skipped, ...error.skipped ],
        failures: error.failures
    });
}

async function publishPreparedResults(
    input: PublishPreparedResultsInput
): Promise<PublishStageResult> {
    const { dependencies, preparedPublishes } = input;
    const published = await dependencies.scheduler.runIndependentSchedule<BuildAndPublishResult, PreparedPublish>({
        packageGenerations: preparedPublishes,
        packageName(entry) {
            return entry.processorOptions.buildOptions.name;
        },
        execute: withFailureCapture(
            dependencies.progressBroadcaster.provider,
            'publish',
            async function ({ processorOptions, result }: PreparedPublish) {
                return dependencies.packageProcessor.publishPreparedPackage(processorOptions, result);
            },
            function ({ processorOptions }) {
                return processorOptions.buildOptions.name;
            }
        ),
        createProgressEvent(event) {
            return publicationProgressOf(event.result);
        }
    });
    return flattenScheduledResult(published);
}

type ReleasePreparationOptions = {
    readonly stage: boolean;
    readonly emitDoneEvents: boolean;
};

export async function determineVersionAndPublishAll(
    dependencies: PublishStageDependencies,
    resolved: ResolvedPackageSchedule,
    options: BuildAndPublishAllOptions
): Promise<PublishStageResult> {
    const prepared = await prepareReleasePackages(dependencies, resolved, {
        stage: options.stage,
        emitDoneEvents: options.dryRun
    });
    if (options.dryRun) {
        return publishResultFromPreparation(prepared);
    }
    if (prepared.isErr) {
        return publishResultFromPreparationFailure(prepared.error, dependencies.progressBroadcaster);
    }
    return publishPreparedResults({ dependencies, preparedPublishes: prepared.value });
}
