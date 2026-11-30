import { fake, type SinonSpy } from 'sinon';
import { Maybe } from 'true-myth';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { LinkedBundle } from '../linker/linked-bundle.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import type { BuildAndPublishOptions, ResolveAndLinkOptions } from '../packtory/map-configuration.ts';
import {
    createPackageProcessor,
    type PackageProcessor,
    type PackageProcessorDependencies
} from '../packtory/package-processor.ts';
import { inspectWorkspace } from './workspace-inspector.ts';
import { versionedBundleWithManifest } from './bundle-fixtures.ts';

export type TransferableFile = {
    readonly inputFilePath: string;
    readonly targetFilePath: string;
    readonly content: string;
    readonly isExecutable: boolean;
};

type VersionedBundleOverrides = {
    readonly dependencies?: Readonly<Record<string, string>>;
};

type EliminationInput = {
    readonly bundle: LinkedBundle;
};

export function createTransferableFile(filePath: string, targetFilePath = filePath.slice(1)): TransferableFile {
    return {
        inputFilePath: filePath,
        targetFilePath,
        content: '',
        isExecutable: false
    };
}

export function createLinkedBundle(name = 'package-a'): LinkedBundle {
    return {
        name,
        contents: [],
        roots: { main: { javaScript: createTransferableFile('/entry.js') } } as const,
        surface: { mode: 'implicit', defaultModuleRoot: 'main' } as const,
        linkedBundleDependencies: new Map(),
        substitutedInputFilePathsByPackageName: new Map(),
        sourceMapTransformsByTargetPath: new Map(),
        externalDependencies: new Map()
    };
}

type ResolvedBundle = Awaited<ReturnType<PackageProcessorDependencies['resourceResolver']['resolve']>>;

export function createResolvedBundle(): ResolvedBundle {
    const { name, roots, surface, externalDependencies } = createLinkedBundle();
    return { name, roots, surface, externalDependencies, contents: [] };
}

export function createAnalyzedBundle(name = 'package-a'): AnalyzedBundle {
    return {
        ...createLinkedBundle(name),
        contents: [],
        sideEffectsField: undefined
    };
}

export function createVersionedBundle(
    name = 'package-a',
    version = '1.2.3',
    overrides: VersionedBundleOverrides = {}
): VersionedBundleWithManifest {
    const javaScript = createTransferableFile('/entry.js');
    return versionedBundleWithManifest({
        name,
        version,
        roots: { main: { javaScript } },
        exportsField: { '.': { import: './entry.js' } },
        mainFile: javaScript,
        packageManifest: {
            name,
            version,
            ...overrides.dependencies === undefined ? {} : { dependencies: overrides.dependencies }
        },
        manifestFile: { filePath: 'package.json', content: '{}', isExecutable: false }
    });
}

export type ProcessorOverrides = {
    readonly emit?: SinonSpy;
    readonly hasSubscribers?: SinonSpy;
    readonly resolve?: SinonSpy;
    readonly linkBundle?: SinonSpy;
    readonly determineCurrentVersion?: SinonSpy;
    readonly findCurrentHeadPublishedVersion?: SinonSpy;
    readonly verifyBundlePublishTarget?: SinonSpy;
    readonly addVersion?: SinonSpy;
    readonly increaseVersion?: SinonSpy;
    readonly checkBundleAlreadyPublished?: SinonSpy;
    readonly publish?: SinonSpy;
    readonly generateSoftwareBillOfMaterials?: SinonSpy;
    readonly smokePublishedArtifact?: SinonSpy;
    readonly eliminate?: SinonSpy;
    readonly repositoryFolder?: string;
};

export type ProcessorContext = {
    readonly processor: PackageProcessor;
    readonly emit: SinonSpy;
    readonly resolve: SinonSpy;
    readonly linkBundle: SinonSpy;
    readonly determineCurrentVersion: SinonSpy;
    readonly findCurrentHeadPublishedVersion: SinonSpy;
    readonly verifyBundlePublishTarget: SinonSpy;
    readonly addVersion: SinonSpy;
    readonly increaseVersion: SinonSpy;
    readonly checkBundleAlreadyPublished: SinonSpy;
    readonly publish: SinonSpy;
    readonly generateSoftwareBillOfMaterials: SinonSpy;
    readonly smokePublishedArtifact: SinonSpy;
};

type ProcessorSpies = {
    readonly emit: SinonSpy;
    readonly hasSubscribers: SinonSpy;
    readonly resolve: SinonSpy;
    readonly linkBundle: SinonSpy;
    readonly determineCurrentVersion: SinonSpy;
    readonly findCurrentHeadPublishedVersion: SinonSpy;
    readonly verifyBundlePublishTarget: SinonSpy;
    readonly addVersion: SinonSpy;
    readonly increaseVersion: SinonSpy;
    readonly checkBundleAlreadyPublished: SinonSpy;
    readonly publish: SinonSpy;
    readonly generateSoftwareBillOfMaterials: SinonSpy;
    readonly smokePublishedArtifact: SinonSpy;
    readonly eliminate: SinonSpy;
};

function providedSpy(provided: Readonly<SinonSpy> | undefined, fallback: SinonSpy): SinonSpy {
    return (provided ?? fallback) as SinonSpy;
}

function createDefaultProcessorSpies(): ProcessorSpies {
    return {
        emit: fake(),
        hasSubscribers: fake.returns(false),
        resolve: fake.resolves(createLinkedBundle()),
        linkBundle: fake.resolves(createLinkedBundle()),
        determineCurrentVersion: fake.resolves(Maybe.nothing()),
        findCurrentHeadPublishedVersion: fake.resolves(undefined),
        verifyBundlePublishTarget: fake.resolves(Maybe.nothing()),
        addVersion: fake.returns(createVersionedBundle()),
        increaseVersion: fake.returns(createVersionedBundle('package-a', '1.2.4')),
        checkBundleAlreadyPublished: fake.resolves({
            alreadyPublishedAsLatest: false,
            previousReleaseArtifacts: Maybe.nothing()
        }),
        publish: fake.resolves(undefined),
        generateSoftwareBillOfMaterials: fake.resolves(undefined),
        smokePublishedArtifact: fake.resolves(undefined),
        eliminate: fake(async function (input: EliminationInput): Promise<AnalyzedBundle> {
            return { ...input.bundle, contents: [], sideEffectsField: undefined };
        })
    };
}

function createProcessorSpies(overrides: ProcessorOverrides): ProcessorSpies {
    const defaults = createDefaultProcessorSpies();
    return {
        emit: providedSpy(overrides.emit, defaults.emit),
        hasSubscribers: providedSpy(overrides.hasSubscribers, defaults.hasSubscribers),
        resolve: providedSpy(overrides.resolve, defaults.resolve),
        linkBundle: providedSpy(overrides.linkBundle, defaults.linkBundle),
        determineCurrentVersion: providedSpy(overrides.determineCurrentVersion, defaults.determineCurrentVersion),
        findCurrentHeadPublishedVersion: providedSpy(
            overrides.findCurrentHeadPublishedVersion,
            defaults.findCurrentHeadPublishedVersion
        ),
        verifyBundlePublishTarget: providedSpy(
            overrides.verifyBundlePublishTarget,
            defaults.verifyBundlePublishTarget
        ),
        addVersion: providedSpy(overrides.addVersion, defaults.addVersion),
        increaseVersion: providedSpy(overrides.increaseVersion, defaults.increaseVersion),
        checkBundleAlreadyPublished: providedSpy(
            overrides.checkBundleAlreadyPublished,
            defaults.checkBundleAlreadyPublished
        ),
        publish: providedSpy(overrides.publish, defaults.publish),
        generateSoftwareBillOfMaterials: providedSpy(
            overrides.generateSoftwareBillOfMaterials,
            defaults.generateSoftwareBillOfMaterials
        ),
        smokePublishedArtifact: providedSpy(overrides.smokePublishedArtifact, defaults.smokePublishedArtifact),
        eliminate: providedSpy(overrides.eliminate, defaults.eliminate)
    };
}

export function createProcessor(overrides: ProcessorOverrides = {}): ProcessorContext {
    const spies = createProcessorSpies(overrides);
    const dependencies = {
        inspectWorkspace,
        progressBroadcaster: { emit: spies.emit, hasSubscribers: spies.hasSubscribers },
        resourceResolver: {
            resolve: spies.resolve,
            resolveWithPromotedDeclarations: spies.resolve,
            resolveWithPromotedDeclarationCompanions: spies.resolve
        },
        linker: { linkBundle: spies.linkBundle },
        bundleEmitter: {
            determineCurrentVersion: spies.determineCurrentVersion,
            findCurrentHeadPublishedVersion: spies.findCurrentHeadPublishedVersion,
            verifyBundlePublishTarget: spies.verifyBundlePublishTarget,
            checkBundleAlreadyPublished: spies.checkBundleAlreadyPublished,
            publish: spies.publish
        },
        versionManager: { addVersion: spies.addVersion, increaseVersion: spies.increaseVersion },
        softwareBillOfMaterialsFileBuilder: { generate: spies.generateSoftwareBillOfMaterials },
        publishedArtifactSmokeGate: { verify: spies.smokePublishedArtifact },
        eliminateBundle: spies.eliminate,
        fileManager: {
            async checkReadability() {
                return { isReadable: true };
            },
            async readFile() {
                return '';
            }
        },
        repositoryFolder: overrides.repositoryFolder ?? '/'
    } as const;

    return {
        processor: createPackageProcessor(dependencies),
        emit: spies.emit,
        resolve: spies.resolve,
        linkBundle: spies.linkBundle,
        determineCurrentVersion: spies.determineCurrentVersion,
        findCurrentHeadPublishedVersion: spies.findCurrentHeadPublishedVersion,
        verifyBundlePublishTarget: spies.verifyBundlePublishTarget,
        addVersion: spies.addVersion,
        increaseVersion: spies.increaseVersion,
        checkBundleAlreadyPublished: spies.checkBundleAlreadyPublished,
        publish: spies.publish,
        generateSoftwareBillOfMaterials: spies.generateSoftwareBillOfMaterials,
        smokePublishedArtifact: spies.smokePublishedArtifact
    };
}

export function createResolveOptions(): ResolveAndLinkOptions {
    return {
        name: 'package-a',
        sourcesFolder: '/source',
        roots: { main: { javaScript: '/source/index.js' } } as const,
        surface: { mode: 'implicit', defaultModuleRoot: 'main' },
        includeSourceMapFiles: true,
        additionalFiles: [ { inputFilePath: '/source/readme.md', targetFilePath: 'readme.md' } ],
        mainPackageManifest: { type: 'module' as const, dependencies: { dependency: '^1.0.0' } },
        additionalChangelogSourceFiles: { packageFiles: [], sharedFiles: [] },
        additionalPackageManifestAttributes: { publishConfig: { access: 'public' } },
        allowMutableSpecifiers: [],
        bundleDependencies: [ createLinkedBundle('bundle-dependency') ],
        bundlePeerDependencies: [ createLinkedBundle('peer-dependency') ]
    };
}

export function createBuildAndPublishOptions(): BuildAndPublishOptions {
    const bundleDependency = createVersionedBundle('bundle-dependency', '1.0.0');
    const peerDependency = createVersionedBundle('peer-dependency', '2.0.0');
    return {
        ...createResolveOptions(),
        versioning: { automatic: true } as const,
        registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
        publishSettings: { access: 'public', softwareBillOfMaterials: { enabled: false } } as const,
        ignoredAttributionPaths: [],
        bundleDependencies: [ bundleDependency ],
        bundlePeerDependencies: [ peerDependency ],
        bundleDependencyClosure: [ bundleDependency, peerDependency ]
    };
}

export function getCallArguments(spy: SinonSpy): unknown[][] {
    return spy.getCalls().map(function (call): unknown[] {
        return Array.from(call.args);
    });
}
