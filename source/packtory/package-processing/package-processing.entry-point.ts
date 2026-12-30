import fileSystem from 'node:fs';
import { InMemoryFileSystemHost, RealFileSystemHost, type FileSystemHost } from '@ts-morph/common';
import { ModuleKind, ModuleResolutionKind, Project, ScriptTarget } from 'ts-morph';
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
import { createProgressBroadcaster, type ProgressBroadcaster } from '../../progress/progress-broadcaster.ts';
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
import { createPacktoryToolVersionResolver } from '../../software-bill-of-materials/tool-version.ts';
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

export type PackageProcessingOptions = {
    readonly promptForOneTimePassword?: (() => Promise<string | undefined>) | undefined;
    readonly continuousIntegrationEnvironment: ContinuousIntegrationEnvironment;
    readonly repositoryFolder?: string | undefined;
    readonly resolveVersionSource?: VersionSourceResolver | undefined;
};

function getEnvironmentVariable(variableName: string): string | undefined {
    const environment = process.env[variableName];
    return environment === undefined || environment.length === 0 ? undefined : environment;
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
            esModuleInterop: true,
            noLib: true,
            target: ScriptTarget.ES2022,
            moduleResolution: ModuleResolutionKind.Node16
        },
        skipLoadingLibFiles: true,
        fileSystem: hostFileSystem
    });
}

function buildDeadCodeEliminator(progressBroadcaster: ProgressBroadcaster): InspectableDeadCodeEliminator {
    return createDeadCodeEliminator({
        progressBroadcaster: progressBroadcaster.provider,
        trace: undefined,
        createProject() {
            return createDeadCodeEliminationProject(new RealFileSystemHost());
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
        deadCodeEliminator: buildDeadCodeEliminator(progressBroadcaster),
        readCurrentGitHead,
        repositoryFolder
    };
}

export function createPackageProcessing(
    options: PackageProcessingOptions
): PackageProcessingRuntime {
    const parts = createPackageProcessingDependencies(options);
    const inspectWorkspace = createWorkspaceInspector(function () {
        return new Project({
            useInMemoryFileSystem: true,
            skipLoadingLibFiles: true,
            compilerOptions: { allowJs: true, checkJs: true, noEmit: true, noLib: true }
        });
    });
    const versionManager = createVersionManager({
        progressBroadcaster: parts.progressBroadcaster.provider,
        inspectWorkspace
    });
    const basePackageProcessor = createPackageProcessor({
        inspectWorkspace,
        progressBroadcaster: parts.progressBroadcaster.provider,
        versionManager,
        bundleEmitter: parts.bundleEmitter,
        linker: { linkBundle },
        resourceResolver: parts.resourceResolver,
        softwareBillOfMaterialsFileBuilder: parts.softwareBillOfMaterialsFileBuilder,
        eliminateBundle: parts.deadCodeEliminator.eliminateBundle,
        fileManager: parts.fileManager,
        publishedArtifactSmokeGate: createNodeArtifactSmokeGate({
            createProject() {
                return createDeadCodeEliminationProject(new InMemoryFileSystemHost());
            },
            collectContents: parts.artifactsBuilder.collectContents,
            fileManager: parts.fileManager,
            repositoryFolder: parts.repositoryFolder
        }),
        repositoryFolder: parts.repositoryFolder
    });
    const packageProcessor = withStageTimings(basePackageProcessor, parts.progressBroadcaster.provider);
    const packEmitter = createPackEmitter({
        artifactsBuilder: parts.artifactsBuilder,
        fileManager: parts.fileManager
    });
    const vendorMaterializer = createVendorMaterializer({ fileManager: parts.fileManager });

    return {
        inputValidator: parts.inputValidator,
        fileManager: parts.fileManager,
        packageProcessor,
        progressBroadcaster: parts.progressBroadcaster,
        deadCodeEliminator: parts.deadCodeEliminator,
        artifactsBuilder: parts.artifactsBuilder,
        versionManager,
        packEmitter,
        vendorMaterializer,
        readCurrentGitHead: parts.readCurrentGitHead,
        repositoryFolder: parts.repositoryFolder
    };
}
