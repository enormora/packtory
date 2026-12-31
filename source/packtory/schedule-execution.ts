import type { PackageConfiguration, PackageForBuild } from '../configuration/configuration.ts';
import type { PackageWithPlan } from '../configuration/package-graph-builder.ts';
import type { ValidatedConfiguration } from '../configuration/validation.ts';
import type { NonEmptyDependencyGenerations } from '../directed-graph/graph.ts';
import type { PackagePublicationProgress } from '../progress/progress-broadcaster.ts';
import type {
    CompletedBundleDependencies,
    ResolvedBundleDependencies,
    ScheduledEntry
} from './options/bundle-dependency-resolution.ts';

export type ConfigurationWithPackages = {
    readonly packages: readonly PackageConfiguration[];
};

type PackageExecutionContext<
    TConfiguration extends ConfigurationWithPackages,
    TPackage
> = {
    readonly entry: TPackage;
    readonly packagePlan: ScheduledEntry<TPackage, unknown, unknown>['packagePlan'];
    readonly configuration: ValidatedConfiguration<TConfiguration>;
};

type SelectNextInput<TResult, TOptions> = {
    readonly result: TResult;
    readonly options: TOptions;
};

type ProgressEventInput<TResult, TOptions> = {
    readonly packageName: string;
    readonly result: TResult;
    readonly options: TOptions;
};

type CreateProgressEvent<TResult, TOptions> = (
    input: ProgressEventInput<TResult, TOptions>
) => PackagePublicationProgress;

export type PackageExecution<TResult, TOptions> = {
    readonly execute: (options: TOptions) => Promise<TResult>;
    readonly createProgressEvent?: CreateProgressEvent<TResult, TOptions> | undefined;
};

export type DependentOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends ConfigurationWithPackages,
    TPackage,
    TDependencies,
    TSchedule = unknown
> = PackageExecution<TResult, TOptions> & {
    readonly configuration: ValidatedConfiguration<TConfiguration>;
    readonly emitScheduledEvents: boolean;
    readonly createOptions: (
        context: PackageExecutionContext<TConfiguration, TPackage> & {
            readonly completedDependencies: TDependencies;
        }
    ) => TOptions;
    readonly selectNext: (input: SelectNextInput<TResult, TOptions>) => TNext;
} & TSchedule;

type DependentOptionsFactory<
    TConfiguration extends ConfigurationWithPackages,
    TPackage,
    TDependencies,
    TOptions
> = Pick<
    DependentOperation<unknown, unknown, TOptions, TConfiguration, TPackage, TDependencies>,
    'configuration' | 'createOptions'
>;

type ScheduledOptionsInput<TPackage, TDependencies> = Pick<
    ScheduledEntry<TPackage, unknown, TDependencies>,
    'completedDependencies' | 'entry' | 'packagePlan'
>;

export function optionsForScheduledEntry<
    TConfiguration extends ConfigurationWithPackages,
    TPackage,
    TDependencies,
    TOptions
>(
    input: DependentOptionsFactory<TConfiguration, TPackage, TDependencies, TOptions>,
    scheduled: ScheduledOptionsInput<TPackage, TDependencies>
): TOptions {
    return input.createOptions({
        configuration: input.configuration,
        entry: scheduled.entry,
        packagePlan: scheduled.packagePlan,
        completedDependencies: scheduled.completedDependencies()
    });
}

type DirectSchedule = { readonly dependencyScope: 'direct'; };

type DirectDependencyOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends ConfigurationWithPackages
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
    readonly packageGenerations: NonEmptyDependencyGenerations<PackageWithPlan & TPackage>;
};

type ClosureDependencyOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends ConfigurationWithPackages,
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

export type IndependentOperation<TResult, TPackage> = PackageExecution<TResult, NoInfer<TPackage>> & {
    readonly packageGenerations: NonEmptyDependencyGenerations<TPackage>;
    readonly packageName: (entry: NoInfer<TPackage>) => string;
};

export type DependencyOperation<
    TResult,
    TNext,
    TOptions,
    TConfiguration extends ConfigurationWithPackages,
    TPackage
> =
    ClosureDependencyOperation<TResult, TNext, TOptions, TConfiguration, TPackage> |
    DirectDependencyOperation<TResult, TNext, TOptions, TConfiguration>;
