import { Project } from 'ts-morph';
import { createPacktoryAnalysisIdentityResolver } from '../software-bill-of-materials/tool-version.ts';
import type { ProgressBroadcaster } from '../progress/progress-broadcaster.ts';
import { createPackageChecks } from '../checks/checks.entry-point.ts';
import { createPacktory, type Packtory } from './packtory.ts';
import { createScheduler } from './scheduler.ts';
import {
    createPackageProcessing,
    importPackageManifest,
    type PackageProcessingOptions
} from './package-processing/package-processing.entry-point.ts';

export type PacktoryRuntime = {
    readonly packtory: Packtory;
    readonly progressBroadcaster: ProgressBroadcaster;
};

export function createPacktoryRuntime(options: PackageProcessingOptions): PacktoryRuntime {
    const parts = createPackageProcessing(options);
    const scheduler = createScheduler({
        progressBroadcastProvider: parts.progressBroadcaster.provider
    });

    return {
        packtory: createPacktory({
            withAnalysisInputs: parts.inputValidator.run,
            scheduler,
            packageProcessor: parts.packageProcessor,
            deadCodeEliminator: parts.deadCodeEliminator,
            inspectSymbols: parts.deadCodeEliminator.inspectSymbolGenerations,
            progressBroadcaster: parts.progressBroadcaster,
            artifactsBuilder: parts.artifactsBuilder,
            fileManager: parts.fileManager,
            repositoryFolder: parts.repositoryFolder,
            versionManager: parts.versionManager,
            runChecks: createPackageChecks({
                repositoryFolder: parts.repositoryFolder,
                fileManager: parts.fileManager,
                inputValidator: parts.inputValidator,
                Project,
                toolIdentity: createPacktoryAnalysisIdentityResolver({ importPackageManifest })
            }),
            packEmitter: parts.packEmitter,
            vendorMaterializer: parts.vendorMaterializer,
            readCurrentGitHead: parts.readCurrentGitHead,
            resolveVersionSource: options.resolveVersionSource
        }),
        progressBroadcaster: parts.progressBroadcaster
    };
}
