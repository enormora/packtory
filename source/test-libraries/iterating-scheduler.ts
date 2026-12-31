import assert from 'node:assert';
import { groupBy, map } from 'remeda';
import { Result } from 'true-myth';
import { isNonEmpty } from '../common/non-empty.ts';
import type { PackageConfiguration } from '../configuration/configuration.ts';
import {
    bindPublicationDependencySchedule,
    bindValidatedDirectSchedule,
    type ScheduledEntry
} from '../packtory/options/bundle-dependency-resolution.ts';
import { optionsForScheduledEntry, type DependentOperation } from '../packtory/schedule-execution.ts';
import type {
    CompletedScheduleResult,
    PackageGenerations,
    Scheduler as PackageScheduler
} from '../packtory/scheduler.ts';
import { assertDefined } from './deep-subset-assertion.ts';

type CaptureSink = {
    readonly push: (value: unknown) => unknown;
};

export type IteratingSchedulerCapture = {
    readonly events: CaptureSink;
    readonly selected: CaptureSink;
    readonly emitScheduledEvents?: boolean | undefined;
};

export function captureSchedulerCalls(): IteratingSchedulerCapture {
    const events: unknown[] = [];
    const selected: unknown[] = [];
    return { events, selected };
}

function recordCapturedSelection(
    capture: Readonly<IteratingSchedulerCapture> | undefined,
    selected: unknown
): void {
    if (capture !== undefined) {
        capture.selected.push(selected);
    }
}

function recordCapturedEvent(capture: Readonly<IteratingSchedulerCapture> | undefined, event: unknown): void {
    if (event !== undefined && capture !== undefined) {
        capture.events.push(event);
    }
}

type NamedScheduledEntry<TEntry> = {
    readonly entry: TEntry;
    readonly generationIndex: number;
};

function scheduledEntryNamed<TEntry>(
    packageGenerations: PackageGenerations<TEntry>,
    nameOf: (entry: TEntry) => string,
    packageName: string
): NamedScheduledEntry<TEntry> {
    const generationIndex = packageGenerations.findIndex(function (generation) {
        return generation.some(function (entry) {
            return nameOf(entry) === packageName;
        });
    });
    const entry = packageGenerations[generationIndex]?.find(function (candidate) {
        return nameOf(candidate) === packageName;
    });
    assertDefined(entry);
    return { entry, generationIndex };
}

function completeIteration<TResult>(
    generations: PackageGenerations<TResult>,
    failures: readonly Error[]
): CompletedScheduleResult<TResult> {
    if (isNonEmpty(failures)) {
        return Result.err({ skipped: [], succeededGenerations: generations, failures });
    }
    assert.ok(isNonEmpty(generations), 'Expected at least one scheduled package');
    return Result.ok(generations);
}

export function createIteratingScheduler(
    packageNames: readonly string[],
    capture?: IteratingSchedulerCapture
): PackageScheduler {
    async function iterate<TEntry, TResult>(
        packageGenerations: PackageGenerations<TEntry>,
        nameOf: (entry: TEntry) => string,
        execute: (entry: TEntry) => Promise<TResult>
    ): Promise<CompletedScheduleResult<TResult>> {
        const failures: Error[] = [];
        const results: { readonly generationIndex: number; readonly result: TResult; }[] = [];
        for (const packageName of packageNames) {
            const { entry, generationIndex } = scheduledEntryNamed(packageGenerations, nameOf, packageName);
            try {
                results.push({ generationIndex, result: await execute(entry) });
            } catch (error) {
                failures.push(error instanceof Error ? error : new Error('Unknown error'));
            }
        }
        const grouped = groupBy(results, function ({ generationIndex }) {
            return generationIndex;
        });
        const generations = Object.values(grouped).map(function (generation) {
            return map(generation, function ({ result }) {
                return result;
            });
        });
        return completeIteration(generations, failures);
    }

    async function iterateDependent<
        TResult,
        TNext,
        TOptions,
        TConfiguration extends { readonly packages: readonly PackageConfiguration[]; },
        TEntry,
        TDependencies
    >(
        input: DependentOperation<TResult, TNext, TOptions, TConfiguration, TEntry, TDependencies>,
        bindSchedule: () => PackageGenerations<ScheduledEntry<TEntry, NoInfer<TNext>, NoInfer<TDependencies>>>
    ): Promise<CompletedScheduleResult<TResult>> {
        if (capture !== undefined) {
            Object.assign(capture, { emitScheduledEvents: input.emitScheduledEvents });
        }
        const generations = bindSchedule();
        return iterate(generations, function ({ packagePlan: { packageConfiguration } }) {
            return packageConfiguration.name;
        }, async function (scheduled) {
            const packageName = scheduled.packagePlan.packageConfiguration.name;
            const options = optionsForScheduledEntry(input, scheduled);
            const result = await input.execute(options);
            const selected = input.selectNext({ result, options });
            scheduled.complete(selected);
            recordCapturedSelection(capture, selected);
            const event = input.createProgressEvent?.({ packageName, result, options });
            recordCapturedEvent(capture, event);
            return result;
        });
    }

    return {
        async runIndependentSchedule(input) {
            return iterate(input.packageGenerations, input.packageName, async function (entry) {
                const result = await input.execute(entry);
                const event = input.createProgressEvent?.({
                    packageName: input.packageName(entry),
                    result,
                    options: entry
                });
                recordCapturedEvent(capture, event);
                return result;
            });
        },
        async runDependencySchedule(input) {
            if (input.dependencyScope === 'direct') {
                return iterateDependent(input, function () {
                    return bindValidatedDirectSchedule(input.configuration.dependencyTopology);
                });
            }
            return iterateDependent(input, function () {
                return bindPublicationDependencySchedule(input.packageGenerations);
            });
        }
    };
}
