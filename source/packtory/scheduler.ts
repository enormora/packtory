import { hasAtLeast, identity, map } from 'remeda';
import { Result } from 'true-myth';
import type { PackageWithPlan } from '../configuration/package-graph-builder.ts';
import type { ValidatedConfiguration } from '../configuration/validation.ts';
import type { DependencyGenerations } from '../directed-graph/graph.ts';
import type { ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import type { PackageConfiguration, PackageForBuild } from '../configuration/configuration.ts';
import type { PartialError, SkippedPackage } from './operation-failures.ts';
import {
    bindPublicationDependencySchedule,
    bindValidatedDirectSchedule,
    type CompletedBundleDependencies,
    type ResolvedBundleDependencies,
    type ScheduledEntry
} from './options/bundle-dependency-resolution.ts';
import { optionsForScheduledEntry, type DependentOperation, type PackageExecution } from './schedule-execution.ts';

export type PackageGenerations<T> = DependencyGenerations<T>;
type PackageGeneration<T> = PackageGenerations<T>[number];

type ScheduledFailure<T> = Pick<PartialError<T>, 'failures' | 'skipped'> & {
    readonly succeededGenerations: PackageGenerations<T>;
};

type FailedGeneration<TResult> = {
    readonly succeededGenerations: readonly [] | readonly [PackageGeneration<TResult>];
    readonly failures: PartialError<TResult>['failures'];
};

export type ScheduledResult<T> = Result<PackageGenerations<T>, ScheduledFailure<T>>;
export type FlattenedScheduledResult<T> = Result<readonly T[], PartialError<T>>;

export function flattenScheduledResult<T>(scheduled: ScheduledResult<T>): FlattenedScheduledResult<T> {
    return scheduled
        .map(function (generations) {
            return generations.flat();
        })
        .mapErr(function ({ succeededGenerations, skipped, failures }) {
            return { succeeded: succeededGenerations.flat(), skipped, failures };
        });
}

export type Scheduler = {
    runForEachScheduledPackage: <
        TResult,
        TNext,
        TOptions,
        TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
        TPackage = PackageForBuild
    >(
        input: RunForEachScheduledPackageInput<TResult, TNext, TOptions, TConfiguration, TPackage>
    ) => Promise<ScheduledResult<TResult>>;
};

type SchedulerDependencies = {
    readonly progressBroadcastProvider: ProgressBroadcastProvider;
};

function toError(error: unknown): Error {
    if (error instanceof Error) {
        return error;
    }

    return new Error('Unknown error');
}

function finalizedPackageResults<TResult, TOptions, TSelection>(
    succeeded: PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>>
): PackageGeneration<TResult> {
    return map(succeeded, function ({ result }) {
        return result;
    });
}

function summarizeGenerationResults<TResult, TOptions, TSelection>(
    generation: PackageGeneration<PromiseSettledResult<PackageSuccess<TResult, TOptions, TSelection>>>
): Result<PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>>, FailedGeneration<TResult>> {
    const [ first ] = generation;
    const succeeded: PackageSuccess<TResult, TOptions, TSelection>[] = [];
    const failures: Error[] = [];
    generation.values().drop(1).forEach(function (settled) {
        if (settled.status === 'fulfilled') {
            succeeded.push(settled.value);
        } else {
            failures.push(toError(settled.reason));
        }
    });
    if (first.status === 'rejected') {
        return Result.err({
            succeededGenerations: hasAtLeast(succeeded, 1) ? [ finalizedPackageResults(succeeded) ] : [],
            failures: [ toError(first.reason), ...failures ]
        });
    }

    const completed: PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>> = [
        first.value,
        ...succeeded
    ];
    if (hasAtLeast(failures, 1)) {
        return Result.err({ succeededGenerations: [ finalizedPackageResults(completed) ], failures });
    }

    return Result.ok(completed);
}

type PackageSuccess<TResult, TOptions, TSelection> = {
    readonly selection: TSelection;
    readonly options: TOptions;
    readonly result: TResult;
};

type GenerationFailure<TResult> = Result<never, ScheduledFailure<TResult>>;

type ScheduledOperation<TResult, TOptions, TPackage> = PackageExecution<TResult, TOptions> & {
    readonly packageGenerations: PackageGenerations<TPackage>;
};

type DirectSchedule = { readonly dependencyScope: 'direct'; };

type DirectDependencyOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; }
> = DependentOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration,
    PackageForBuild,
    ResolvedBundleDependencies<TNext>,
    DirectSchedule
>;

type ClosureSchedule<TPackage> = {
    readonly dependencyScope: 'closure';
    readonly packageGenerations: PackageGenerations<PackageWithPlan & TPackage>;
};

type ClosureDependencyOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
    TPackage
> = DependentOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration,
    PackageWithPlan & TPackage,
    CompletedBundleDependencies<TNext>,
    ClosureSchedule<TPackage>
>;

type IndependentOperation<TResult, TPackage> = ScheduledOperation<TResult, NoInfer<TPackage>, TPackage> & {
    readonly mode: 'independent';
    readonly packageName: (entry: NoInfer<TPackage>) => string;
};

type ScheduledOperations<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
    TPackage
> = readonly [
    ClosureDependencyOperation<TResult, TNext, TOptions, TConfiguration, TPackage>,
    DirectDependencyOperation<TResult, TNext, TOptions, TConfiguration>,
    IndependentOperation<TResult, TPackage>
];

type RunForEachScheduledPackageInput<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
    TPackage
> = ScheduledOperations<TResult, TNext, TOptions, TConfiguration, TPackage>[number];

type ExecutionPlan<TResult, TOptions, TPackage, TSelection> = {
    readonly selectPackage: (entry: TPackage) => TSelection;
    readonly packageName: (selection: TSelection) => string;
    readonly createOptions: (entry: TPackage, selection: TSelection) => TOptions;
    readonly completeGeneration: (
        succeeded: PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>>
    ) => PackageGeneration<TResult>;
};

export function createScheduler(dependencies: SchedulerDependencies): Scheduler {
    const { progressBroadcastProvider } = dependencies;

    async function executeAndReportError<TResult, TOptions>(
        packageName: string,
        options: TOptions,
        execute: (options: TOptions) => Promise<TResult>
    ): Promise<TResult> {
        try {
            return await execute(options);
        } catch (error: unknown) {
            progressBroadcastProvider.emit('error', { packageName, error: toError(error) });
            throw error;
        }
    }

    async function runForGeneration<TResult, TOptions, TPackage, TSelection>(
        packages: PackageGeneration<TPackage>,
        operation: ScheduledOperation<TResult, TOptions, TPackage>,
        plan: ExecutionPlan<TResult, TOptions, TPackage, TSelection>
    ): Promise<Result<PackageGeneration<PackageSuccess<TResult, TOptions, TSelection>>, FailedGeneration<TResult>>> {
        const executePackage = async function (
            entry: TPackage
        ): Promise<PackageSuccess<TResult, TOptions, TSelection>> {
            const selection = plan.selectPackage(entry);
            const packageName = plan.packageName(selection);
            const options = plan.createOptions(entry, selection);
            const result = await executeAndReportError(packageName, options, operation.execute);
            const { createProgressEvent } = operation;
            if (createProgressEvent !== undefined) {
                const progress = createProgressEvent.call(operation, { packageName, result, options });
                progressBroadcastProvider.emit('done', { packageName, ...progress });
            }
            return { selection, result, options };
        };

        const results = await Promise.allSettled(map(packages, executePackage));
        return summarizeGenerationResults(results);
    }

    function emitScheduledEventForAllPackages<
        TConfiguration extends { readonly packages: readonly PackageConfiguration[]; }
    >(
        configuration: ValidatedConfiguration<TConfiguration>
    ): void {
        for (const packageConfiguration of configuration.packtoryConfiguration.packages) {
            progressBroadcastProvider.emit('scheduled', { packageName: packageConfiguration.name });
        }
    }

    function failGeneration<TResult, TOptions, TPackage, TSelection>(
        succeededGenerations: PackageGenerations<TResult>,
        generationError: FailedGeneration<TResult>,
        remainingGenerations: PackageGenerations<TPackage>,
        plan: ExecutionPlan<TResult, TOptions, TPackage, TSelection>
    ): GenerationFailure<TResult> {
        const skipped = remainingGenerations.flat().map(function (packageEntry): SkippedPackage {
            const entry = {
                packageName: plan.packageName(plan.selectPackage(packageEntry)),
                reason: 'An earlier dependency generation failed'
            };
            progressBroadcastProvider.emit('skipped', entry);
            return entry;
        });
        return Result.err({
            skipped,
            succeededGenerations: [ ...succeededGenerations, ...generationError.succeededGenerations ],
            failures: generationError.failures
        });
    }

    async function runExecutionPlan<TResult, TOptions, TPackage, TSelection>(
        operation: ScheduledOperation<TResult, TOptions, TPackage>,
        plan: ExecutionPlan<TResult, TOptions, TPackage, TSelection>
    ): Promise<ScheduledResult<TResult>> {
        const completedGenerations: PackageGeneration<TResult>[] = [];

        const generations = operation.packageGenerations;
        for (const [ index, generation ] of generations.entries()) {
            const generationResult = await runForGeneration(generation, operation, plan);
            if (generationResult.isErr) {
                return failGeneration(completedGenerations, generationResult.error, generations.slice(index + 1), plan);
            }

            completedGenerations.push(plan.completeGeneration(generationResult.value));
        }

        return Result.ok(completedGenerations);
    }

    async function runDependent<
        TResult,
        TNext,
        TOptions,
        TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
        TPackage,
        TDependencies
    >(
        input: DependentOperation<TResult, TNext, TOptions, TConfiguration, TPackage, TDependencies>,
        bindSchedule: () => PackageGenerations<ScheduledEntry<TPackage, TNext, TDependencies>>
    ): Promise<ScheduledResult<TResult>> {
        const { configuration } = input;
        if (input.emitScheduledEvents) {
            emitScheduledEventForAllPackages(configuration);
        }

        const packageGenerations = bindSchedule();
        return runExecutionPlan({
            packageGenerations,
            execute: input.execute,
            createProgressEvent: input.createProgressEvent
        }, {
            selectPackage(entry) {
                return entry;
            },
            packageName({ packagePlan: { packageConfiguration } }) {
                return packageConfiguration.name;
            },
            createOptions(selection) {
                return optionsForScheduledEntry(input, selection);
            },
            completeGeneration(succeeded) {
                return map(succeeded, function ({ selection, result, options }) {
                    selection.complete(input.selectNext({ result, options }));
                    return result;
                });
            }
        });
    }

    return {
        async runForEachScheduledPackage<
            TResult,
            TNext,
            TOptions,
            TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
            TPackage
        >(input: RunForEachScheduledPackageInput<TResult, TNext, TOptions, TConfiguration, TPackage>) {
            if (input.mode === 'independent') {
                return runExecutionPlan(input, {
                    selectPackage: input.packageName,
                    packageName: identity(),
                    createOptions: identity(),
                    completeGeneration: finalizedPackageResults
                });
            }
            if (input.dependencyScope === 'direct') {
                return runDependent(input, function () {
                    return bindValidatedDirectSchedule<TNext>(input.configuration.dependencyTopology);
                });
            }
            return runDependent(input, function () {
                return bindPublicationDependencySchedule<PackageWithPlan & TPackage, TNext>(input.packageGenerations);
            });
        }
    };
}
