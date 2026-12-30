import { Project } from 'ts-morph';
import { createPacktoryAnalysisIdentityResolver } from '../software-bill-of-materials/tool-version.ts';
import type { ProgressBroadcaster } from '../progress/progress-broadcaster.ts';
import { createPackageChecks } from '../checks/checks.entry-point.ts';
import { createPacktory, type Packtory } from './packtory.ts';
import { createScheduler } from './scheduler.ts';
import {
    createPackageProcessing,
    importPackageManifest,
    type DecorateElimination,
    type PackageProcessingOptions
} from './package-processing/package-processing.entry-point.ts';

export type PacktoryRuntime = {
    readonly packtory: Packtory;
    readonly progressBroadcaster: ProgressBroadcaster;
};

export function createPacktoryRuntime(
    options: PackageProcessingOptions,
    decorate: DecorateElimination | undefined
): PacktoryRuntime {
    const { inputValidator, ...parts } = createPackageProcessing(options, decorate);
    const scheduler = createScheduler({ progressBroadcastProvider: parts.progressBroadcaster.provider });
    const runChecks = createPackageChecks({
        repositoryFolder: parts.repositoryFolder,
        fileManager: parts.fileManager,
        inputValidator,
        Project,
        toolIdentity: createPacktoryAnalysisIdentityResolver({ importPackageManifest })
    });
    const packtory = createPacktory({
        ...parts,
        withAnalysisInputs: inputValidator.run,
        scheduler,
        inspectSymbols: parts.deadCodeEliminator.inspectSymbolGenerations,
        runChecks,
        resolveVersionSource: options.resolveVersionSource
    });
    return { packtory, progressBroadcaster: parts.progressBroadcaster };
}
