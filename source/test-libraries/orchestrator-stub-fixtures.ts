import { Result } from 'true-myth';
import type { DeadCodeEliminator } from '../dead-code-eliminator/analyzed-bundle.ts';
import { mapDependencyGenerations } from '../directed-graph/graph.ts';
import type { PackageProcessor } from '../packtory/package-processing/package-processor.ts';
import type { ProgressBroadcaster } from '../packtory/packtory-results.ts';
import type { PartialError } from '../packtory/operation-failures.ts';
import type { CompletedScheduleResult, Scheduler as PackageScheduler } from '../packtory/scheduler.ts';
import { createLinkedBundle } from './package-processor-test-support.ts';
import { createTestProgressBroadcaster } from './result-helpers.ts';

const emptyEliminatorValue: DeadCodeEliminator = {
    eliminateEmptySchedule() {
        return [];
    },
    async eliminateGenerations(generations) {
        return mapDependencyGenerations(generations, function (input) {
            return { input, bundle: { ...input.bundle, contents: [], sideEffectsField: undefined } };
        });
    }
};

export const stubPackageProcessor: PackageProcessor = {
    async resolveAndLink() {
        return createLinkedBundle();
    },
    async resolveAndLinkWithPromotedDeclarationCompanions() {
        return createLinkedBundle();
    },
    async build() {
        throw new Error('Unexpected package processor call to build');
    },
    async buildAndPublish() {
        throw new Error('Unexpected package processor call to buildAndPublish');
    },
    async publishPreparedPackage() {
        throw new Error('Unexpected package processor call to publishPreparedPackage');
    },
    async tryBuildAndPublish() {
        throw new Error('Unexpected package processor call to tryBuildAndPublish');
    }
};

async function unexpectedSchedule(): Promise<never> {
    throw new Error('Unexpected package scheduling');
}

export const unusedScheduler: PackageScheduler = {
    runDependencySchedule: unexpectedSchedule,
    runIndependentSchedule: unexpectedSchedule
};

export const emptyDeadCodeEliminator = emptyEliminatorValue;
export const stubProgressBroadcaster = createTestProgressBroadcaster();

type FailingSchedulerError = PartialError<never>;

type FailingDependencies = {
    readonly packageProcessor: PackageProcessor;
    readonly scheduler: PackageScheduler;
    readonly progressBroadcaster: ProgressBroadcaster;
    readonly repositoryFolder: string;
};

export function failingScheduler(error: FailingSchedulerError): PackageScheduler {
    async function failSchedule(): Promise<CompletedScheduleResult<never>> {
        return Result.err({ skipped: error.skipped, failures: error.failures, succeededGenerations: [] });
    }
    return { runDependencySchedule: failSchedule, runIndependentSchedule: failSchedule };
}

export function failingDependencies(message: string): FailingDependencies {
    return {
        packageProcessor: stubPackageProcessor,
        scheduler: failingScheduler({ skipped: [], succeeded: [], failures: [ new Error(message) ] }),
        progressBroadcaster: stubProgressBroadcaster,
        repositoryFolder: '/'
    };
}
