import fileSystem from 'node:fs';
import { InMemoryFileSystemHost, RealFileSystemHost, type FileSystemHost } from '@ts-morph/common';
import { ModuleKind, ModuleResolutionKind, Project, ScriptTarget, ts } from 'ts-morph';
import { z } from 'zod/mini';
import type {
    AnalyzedBundle,
    DeadCodeEliminator,
    EliminationInput
} from '../../dead-code-eliminator/analyzed-bundle.ts';
import { maybeEmitElimination } from '../../dead-code-eliminator/elimination-emitter.ts';
import { eliminationInputIdentity } from '../../dead-code-eliminator/elimination-input-identity.ts';
import { compilerInputsSchema, observeCompilerInputs } from '../../dependency-scanner/compiler-inputs.ts';
import { createWorkspaceInspector } from '../../report/inspectors/inspect-workspace.ts';
import { createArtifactsBuilder, type ArtifactsBuilder } from '../../artifacts/artifacts-builder.ts';
import { createBundleEmitter, type BundleEmitter } from '../../bundle-emitter/emitter.ts';
import { createPackEmitter, type PackEmitter } from '../../pack-emitter/pack-emitter.ts';
import { createVendorMaterializer, type VendorMaterializer } from '../../vendor-materializer/vendor-materializer.ts';
import {
    getContinuousIntegrationRepositoryAddress,
    type ContinuousIntegrationEnvironment
} from '../../bundle-emitter/repository-coherence.ts';
import { createDeadCodeEliminator, type InspectableDeadCodeEliminator } from '../../dead-code-eliminator/eliminator.ts';
import { createDependencyScanner, type DependencyScanner } from '../../dependency-scanner/scanner.ts';
import { getReferencedModules } from '../../dependency-scanner/source-file-references.ts';
import { createSourceMapFileLocator } from '../../dependency-scanner/source-map-file-locator.ts';
import { createSharedProjectAnalyzer } from '../../dependency-scanner/shared-project-analyzer.ts';
import {
    createCompilerInputValidator,
    type CompilerInputValidator
} from '../../dependency-scanner/compiler-input-validator.ts';
import type { FileManager } from '../../file-manager/file-manager.ts';
import { createFileManager } from '../../file-manager/node-file-manager.ts';
import { linkBundle } from '../../linker/linker.ts';
import type { VersionSourceResolver } from '../map-configuration.ts';
import {
    createProgressBroadcaster,
    type ProgressBroadcaster,
    type ProgressBroadcastProvider
} from '../../progress/progress-broadcaster.ts';
import { withStageTimings } from '../../report/decorators.ts';
import { createResourceResolver, type ResourceResolver } from '../../resource-resolver/resource-resolver.ts';
import { createTarballBuilder } from '../../tar/tarball-builder.ts';
import { createZipBuilder } from '../../zip/zip-builder.ts';
import { createVersionManager, type VersionManager } from '../../version-manager/manager.ts';
import { createClock } from '../../common/clock.ts';
import { createCurrentGitHeadReader, type CurrentGitHeadReader } from '../../git/current-git-head.ts';
import {
    createChildProcessGitCommandExecutor,
    createGitCommandRunner,
    spawnChildProcessGitCommand
} from '../../git/git-command.ts';
import { createLicenseResolver } from '../../software-bill-of-materials/license-resolver.ts';
import {
    createSoftwareBillOfMaterialsFileBuilder,
    type SoftwareBillOfMaterialsFileBuilder
} from '../../software-bill-of-materials/software-bill-of-materials-file.ts';
import {
    createSoftwareBillOfMaterialsSerializer
} from '../../software-bill-of-materials/software-bill-of-materials-serializer.ts';
import {
    createPacktoryAnalysisIdentityResolver,
    createPacktoryToolVersionResolver
} from '../../software-bill-of-materials/tool-version.ts';
import { createNodeArtifactSmokeGate } from '../published-artifact/published-artifact.entry-point.ts';
import { createNpmRegistryClient } from '../../bundle-emitter/registry/registry.entry-point.ts';
import { createPackageProcessor, type PackageProcessor } from './package-processor.ts';

export async function importPackageManifest(specifier: string): Promise<unknown> {
    return await import(specifier, { with: { type: 'json' } });
}

export type PackageProcessingRuntime = {
    readonly inputValidator: CompilerInputValidator;
    readonly fileManager: FileManager;
    readonly packageProcessor: PackageProcessor;
    readonly progressBroadcaster: ProgressBroadcaster;
    readonly deadCodeEliminator: InspectableDeadCodeEliminator;
    readonly artifactsBuilder: ArtifactsBuilder;
    readonly versionManager: VersionManager;
    readonly packEmitter: PackEmitter;
    readonly vendorMaterializer: VendorMaterializer;
    readonly readCurrentGitHead: CurrentGitHeadReader;
    readonly repositoryFolder: string;
};

type Eliminate = DeadCodeEliminator['eliminateGenerations'];
type ObservedElimination<T> = {
    readonly outputs: T;
    readonly inputs: unknown;
};
type EliminationRuntime = {
    readonly eliminate: Eliminate;
    readonly fingerprint: (inputs: Parameters<Eliminate>[0]) => string | null;
    readonly observe: <T>(run: (eliminate: Eliminate) => Promise<T>) => Promise<ObservedElimination<T>>;
    readonly validate: (inputs: unknown) => Promise<boolean>;
    readonly report: (bundles: readonly (readonly [EliminationInput['bundle'], AnalyzedBundle])[]) => void;
    readonly resolveVersions: () => Promise<string>;
};
export type DecorateElimination = (analysis: EliminationRuntime) => Eliminate;

export type PackageProcessingOptions = {
    readonly promptForOneTimePassword?: (() => Promise<string | undefined>) | undefined;
    readonly continuousIntegrationEnvironment: ContinuousIntegrationEnvironment;
    readonly repositoryFolder?: string | undefined;
    readonly resolveVersionSource?: VersionSourceResolver | undefined;
};

function getEnvironmentVariable(variableName: string): string | undefined {
    const value = process.env[variableName];
    return value === '' ? undefined : value;
}

function createDependencyScannerWith(
    fileManager: FileManager,
    inputValidator: CompilerInputValidator
): DependencyScanner {
    const sourceMapFileLocator = createSourceMapFileLocator({ fileManager });
    const typescriptProjectAnalyzer = createSharedProjectAnalyzer({
        Project,
        getReferencedModules,
        inputValidator,
        fileSystemHost: new RealFileSystemHost()
    });
    return createDependencyScanner({ sourceMapFileLocator, typescriptProjectAnalyzer });
}

function buildSoftwareBillOfMaterialsFileBuilder(fileManager: FileManager): SoftwareBillOfMaterialsFileBuilder {
    return createSoftwareBillOfMaterialsFileBuilder({
        licenseResolver: createLicenseResolver({ fileManager }),
        softwareBillOfMaterialsSerializer: createSoftwareBillOfMaterialsSerializer(),
        toolVersionProvider: createPacktoryToolVersionResolver({ importPackageManifest }),
        projectFolder: process.cwd()
    });
}

function buildBundleEmitter(
    options: PackageProcessingOptions,
    artifactsBuilder: ArtifactsBuilder,
    readCurrentGitHead: CurrentGitHeadReader
): BundleEmitter {
    const registryClient = createNpmRegistryClient({
        clock: createClock(),
        getEnvironmentVariable,
        promptForOneTimePassword: options.promptForOneTimePassword
    });
    return createBundleEmitter({
        registryClient,
        artifactsBuilder,
        continuousIntegrationRepositoryAddress: getContinuousIntegrationRepositoryAddress(
            options.continuousIntegrationEnvironment
        ),
        readCurrentGitHead
    });
}

function createDeadCodeEliminationProject(hostFileSystem: FileSystemHost): Project {
    return new Project({
        compilerOptions: {
            allowJs: true,
            module: ModuleKind.Node16,
            moduleDetection: ts.ModuleDetectionKind.Legacy,
            esModuleInterop: true,
            noLib: true,
            target: ScriptTarget.ES2022,
            moduleResolution: ModuleResolutionKind.Node16
        },
        skipLoadingLibFiles: true,
        fileSystem: hostFileSystem
    });
}

function buildDeadCodeEliminator(
    progressBroadcaster: ProgressBroadcastProvider,
    createHost: () => FileSystemHost
): InspectableDeadCodeEliminator {
    return createDeadCodeEliminator({
        progressBroadcaster,
        trace: undefined,
        createProject() {
            return createDeadCodeEliminationProject(createHost());
        }
    });
}

type PackageProcessingDependencies = {
    readonly inputValidator: CompilerInputValidator;
    readonly fileManager: FileManager;
    readonly progressBroadcaster: ProgressBroadcaster;
    readonly artifactsBuilder: ArtifactsBuilder;
    readonly bundleEmitter: BundleEmitter;
    readonly resourceResolver: ResourceResolver;
    readonly softwareBillOfMaterialsFileBuilder: SoftwareBillOfMaterialsFileBuilder;
    readonly deadCodeEliminator: InspectableDeadCodeEliminator;
    readonly readCurrentGitHead: CurrentGitHeadReader;
    readonly repositoryFolder: string;
};

function decoratePackageElimination(
    parts: PackageProcessingDependencies,
    decorate: DecorateElimination
): InspectableDeadCodeEliminator {
    const { deadCodeEliminator, inputValidator, progressBroadcaster: { provider } } = parts;
    return {
        ...deadCodeEliminator,
        eliminateGenerations: decorate({
            eliminate: deadCodeEliminator.eliminateGenerations,
            fingerprint: eliminationInputIdentity,
            async observe(run) {
                const observation = observeCompilerInputs(new RealFileSystemHost());
                const { eliminateGenerations } = buildDeadCodeEliminator(provider, function () {
                    return observation.fileSystemHost;
                });
                return { outputs: await run(eliminateGenerations), inputs: observation.snapshot() };
            },
            async validate(inputs) {
                const parsed = z.safeParse(compilerInputsSchema, inputs);
                return parsed.success && await inputValidator.isCurrent(parsed.data);
            },
            report: maybeEmitElimination.bind(undefined, provider),
            resolveVersions: createPacktoryAnalysisIdentityResolver({ importPackageManifest })
        })
    };
}

function createPackageProcessingDependencies(options: PackageProcessingOptions): PackageProcessingDependencies {
    const repositoryFolder = options.repositoryFolder ?? process.cwd();
    const fileManager = createFileManager({ hostFileSystem: fileSystem.promises });
    const runGitCommand = createGitCommandRunner(createChildProcessGitCommandExecutor(spawnChildProcessGitCommand));
    const readCurrentGitHead = createCurrentGitHeadReader({
        repositoryFolder,
        runGitCommand
    });
    const inputValidator = createCompilerInputValidator(fileManager);
    const dependencyScanner = createDependencyScannerWith(fileManager, inputValidator);
    const progressBroadcaster = createProgressBroadcaster();
    const artifactsBuilder = createArtifactsBuilder({
        fileManager,
        tarballBuilder: createTarballBuilder(),
        zipBuilder: createZipBuilder(),
        progressBroadcaster: progressBroadcaster.provider
    });
    return {
        inputValidator,
        fileManager,
        progressBroadcaster,
        artifactsBuilder,
        bundleEmitter: buildBundleEmitter(options, artifactsBuilder, readCurrentGitHead),
        resourceResolver: createResourceResolver({ fileManager, dependencyScanner }),
        softwareBillOfMaterialsFileBuilder: buildSoftwareBillOfMaterialsFileBuilder(fileManager),
        deadCodeEliminator: buildDeadCodeEliminator(progressBroadcaster.provider, function () {
            return new RealFileSystemHost();
        }),
        readCurrentGitHead,
        repositoryFolder
    };
}

export function createPackageProcessing(
    options: PackageProcessingOptions,
    decorate: DecorateElimination | undefined
): PackageProcessingRuntime {
    const parts = createPackageProcessingDependencies(options);
    const { bundleEmitter, resourceResolver, softwareBillOfMaterialsFileBuilder, ...runtime } = parts;
    const { artifactsBuilder, fileManager, progressBroadcaster: { provider }, repositoryFolder } = runtime;
    const inspectWorkspace = createWorkspaceInspector(function () {
        return new Project({
            useInMemoryFileSystem: true,
            skipLoadingLibFiles: true,
            compilerOptions: { allowJs: true, checkJs: true, noEmit: true, noLib: true }
        });
    });
    const versionManager = createVersionManager({
        progressBroadcaster: provider,
        inspectWorkspace
    });
    const basePackageProcessor = createPackageProcessor({
        inspectWorkspace,
        progressBroadcaster: provider,
        versionManager,
        bundleEmitter,
        linker: { linkBundle },
        resourceResolver,
        softwareBillOfMaterialsFileBuilder,
        eliminateBundle: parts.deadCodeEliminator.eliminateBundle,
        fileManager,
        publishedArtifactSmokeGate: createNodeArtifactSmokeGate({
            createProject() {
                return createDeadCodeEliminationProject(new InMemoryFileSystemHost());
            },
            collectContents: artifactsBuilder.collectContents,
            fileManager,
            repositoryFolder
        }),
        repositoryFolder
    });
    const packageProcessor = withStageTimings(basePackageProcessor, provider);
    const packEmitter = createPackEmitter({
        artifactsBuilder,
        fileManager
    });
    const vendorMaterializer = createVendorMaterializer({ fileManager });

    return {
        ...runtime,
        packageProcessor,
        deadCodeEliminator: decorate === undefined
            ? parts.deadCodeEliminator
            : decoratePackageElimination(parts, decorate),
        versionManager,
        packEmitter,
        vendorMaterializer
    };
}
