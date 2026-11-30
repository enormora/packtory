import type { PackageConfiguration } from '../configuration/configuration.ts';
import type { ValidatedConfiguration } from '../configuration/validation.ts';
import type { PackagePublicationProgress } from '../progress/progress-broadcaster.ts';
import type { ScheduledEntry } from './options/bundle-dependency-resolution.ts';

type PackageExecutionContext<
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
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
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
    TPackage,
    TDependencies,
    TSchedule = unknown
> = PackageExecution<TResult, TOptions> & {
    readonly mode: 'dependent';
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
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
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
    TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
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
