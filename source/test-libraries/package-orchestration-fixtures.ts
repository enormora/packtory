import { fake, type SinonSpy } from 'sinon';
import { Maybe, Result } from 'true-myth';
import { mapDependencyGenerations } from '../directed-graph/graph.ts';
import { createPacktory, type Packtory } from '../packtory/packtory.ts';
import { createScheduler } from '../packtory/scheduler.ts';
import {
    analyzedBundleResource,
    bundleResource,
    linkedBundle,
    versionedBundleWithManifest,
    type BundleFixtureLinkedBundle,
    type BundleFixtureVersionedBundleWithManifest
} from './bundle-fixtures.ts';
import { fakeCheckRunner } from './check-fixtures.ts';
import { createTestEliminator, type TestEliminator } from './eliminator-fixtures.ts';
import {
    createTestProgressBroadcaster,
    type TestProgressBroadcaster
} from './result-helpers.ts';

type PublicationOutcome = { readonly type: 'none'; } | { readonly type: 'published'; };

type TestProgressBroadcasterFixture = TestProgressBroadcaster;

export type TestDeadCodeEliminator = TestEliminator;

type TestPackageProcessor = {
    readonly resolveAndLink: SinonSpy;
    readonly resolveAndLinkWithPromotedDeclarationCompanions: SinonSpy;
    readonly tryBuildAndPublish: SinonSpy;
    readonly buildAndPublish: SinonSpy;
    readonly publishPreparedPackage: SinonSpy;
    readonly build: () => Promise<never>;
};

type CollectContents = () => readonly {
    readonly filePath: string;
    readonly content: string;
    readonly isExecutable: boolean;
}[];

export type ResolveOptionsInput = {
    readonly name: string;
};

type BuildOptionsInput = {
    readonly buildOptions: { readonly name: string; };
};

const noPublicationOutcome: Extract<PublicationOutcome, { readonly type: 'none'; }> = { type: 'none' };

const publishedOutcome: Extract<PublicationOutcome, { readonly type: 'published'; }> = { type: 'published' };

const releasePlanFileReader = {
    async checkDirectory() {
        return { exists: false as const };
    },
    async checkReadability() {
        return { isReadable: true };
    },
    async readFile() {
        return '';
    }
};

export function createLinkedBundle(name: string, inputFilePath = `/${name}/index.js`): BundleFixtureLinkedBundle {
    return linkedBundle({
        name,
        contents: [ { ...bundleResource(inputFilePath, { targetFilePath: 'index.js' }), isSubstituted: false } ],
        roots: { main: { javaScript: { inputFilePath, targetFilePath: 'index.js', content: '', isExecutable: false } } }
    });
}

function createVersionedBundle(name: string): BundleFixtureVersionedBundleWithManifest {
    return versionedBundleWithManifest({
        name,
        version: '1.0.0',
        mainFile: { inputFilePath: `/${name}/index.js`, targetFilePath: 'index.js' },
        packageManifest: { name, version: '1.0.0' },
        manifestFile: { filePath: 'package.json', content: '{}' }
    });
}

export function createConfigurationWithoutRegistry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        commonPackageSettings: {
            sourcesFolder: '/source',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' }
        },
        packages: [ { name: 'package-a', roots: { main: { javaScript: 'package-a/index.js' } } } ],
        ...overrides
    };
}

export function createConfigurationWithRegistry(overrides: Record<string, unknown> = {}): Record<string, unknown> {
    return {
        registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
        ...createConfigurationWithoutRegistry(),
        ...overrides
    };
}

export type PacktoryFactoryOverrides = {
    readonly collectContents?: CollectContents;
    readonly resolveAndLink?: SinonSpy;
    readonly tryBuildAndPublish?: SinonSpy;
    readonly buildAndPublish?: SinonSpy;
    readonly deadCodeEliminator?: TestDeadCodeEliminator;
};

export type PacktoryUnderTest = {
    readonly packtory: Packtory;
    readonly resolveAndLink: SinonSpy;
    readonly tryBuildAndPublish: SinonSpy;
    readonly buildAndPublish: SinonSpy;
    readonly scheduler: {
        readonly runDependencySchedule: SinonSpy;
    };
    readonly progressBroadcaster: TestProgressBroadcasterFixture;
};

export type TestPackageEntry = {
    readonly name: string;
    readonly roots: { readonly main: { readonly javaScript: string; }; };
};

export const twoPackageEntries: readonly TestPackageEntry[] = [
    { name: 'package-a', roots: { main: { javaScript: 'package-a/index.js' } } },
    { name: 'package-b', roots: { main: { javaScript: 'package-b/index.js' } } }
];

function fallback<TValue>(value: TValue | undefined, defaultValue: TValue): TValue {
    return value ?? defaultValue;
}

function createResolveAndLinkSpy(): SinonSpy {
    return fake(async function (options: ResolveOptionsInput) {
        return createLinkedBundle(options.name);
    });
}

function createTryBuildAndPublishSpy(): SinonSpy {
    return fake(async function (options: BuildOptionsInput) {
        return {
            bundle: createVersionedBundle(options.buildOptions.name),
            status: 'initial-version' as const,
            publication: noPublicationOutcome,
            extraFiles: [],
            previousReleaseArtifacts: Maybe.nothing()
        };
    });
}

function createBuildAndPublishSpy(): SinonSpy {
    return fake(async function (options: BuildOptionsInput) {
        return {
            bundle: createVersionedBundle(options.buildOptions.name),
            status: 'new-version' as const,
            publication: publishedOutcome,
            extraFiles: [],
            previousReleaseArtifacts: Maybe.nothing()
        };
    });
}

export function createPacktoryUnderTest(overrides: PacktoryFactoryOverrides = {}): PacktoryUnderTest {
    const resolveAndLink = fallback(overrides.resolveAndLink, createResolveAndLinkSpy());
    const tryBuildAndPublish = fallback(overrides.tryBuildAndPublish, createTryBuildAndPublishSpy());
    const buildAndPublish = fallback(overrides.buildAndPublish, createBuildAndPublishSpy());
    const progressBroadcaster = createTestProgressBroadcaster();
    const scheduler = createScheduler({ progressBroadcastProvider: progressBroadcaster.provider });
    const runDependencySchedule = fake();
    const packageProcessor: TestPackageProcessor = {
        resolveAndLink,
        resolveAndLinkWithPromotedDeclarationCompanions: resolveAndLink,
        tryBuildAndPublish,
        buildAndPublish,
        publishPreparedPackage: buildAndPublish,
        async build() {
            throw new Error('Not implemented in tests');
        }
    };

    return {
        packtory: createPacktory({
            async withAnalysisInputs(analyze) {
                return analyze();
            },
            inspectSymbols: createTestEliminator().inspectSymbolGenerations,
            packageProcessor,
            scheduler: {
                async runDependencySchedule(input) {
                    runDependencySchedule(input);
                    return scheduler.runDependencySchedule(input);
                },
                runIndependentSchedule: scheduler.runIndependentSchedule
            },
            deadCodeEliminator: fallback(overrides.deadCodeEliminator, createTestEliminator()),
            progressBroadcaster,
            artifactsBuilder: {
                collectContents: fallback(overrides.collectContents, function () {
                    return [];
                })
            },
            fileManager: releasePlanFileReader,
            repositoryFolder: '/',
            runChecks: fakeCheckRunner(),
            versionManager: {
                addVersion() {
                    throw new Error('versionManager.addVersion not implemented in tests');
                },
                addVersionWithSurface() {
                    throw new Error('versionManager.addVersionWithSurface not implemented in tests');
                },
                increaseVersion() {
                    throw new Error('versionManager.increaseVersion not implemented in tests');
                }
            },
            packEmitter: {
                async pack() {
                    throw new Error('packEmitter.pack not implemented in tests');
                }
            },
            vendorMaterializer: {
                createSession() {
                    return {
                        async materializeExternals() {
                            return Result.ok({ entries: [], packageNames: [], peerRequirements: new Map() });
                        }
                    };
                },
                async materializeExternals() {
                    return Result.ok({
                        entries: [],
                        packageNames: [],
                        peerRequirements: new Map<string, readonly string[]>()
                    });
                }
            },
            async readCurrentGitHead() {
                return undefined;
            }
        }),
        resolveAndLink,
        tryBuildAndPublish,
        buildAndPublish,
        scheduler: { runDependencySchedule },
        progressBroadcaster
    };
}

export function createPureSideEffectsEliminator(): TestDeadCodeEliminator {
    return {
        eliminateEmptySchedule() {
            return [];
        },
        async eliminateGenerations(generations) {
            return mapDependencyGenerations(generations, function (input) {
                return {
                    input,
                    bundle: {
                        ...input.bundle,
                        contents: [
                            analyzedBundleResource('/package-a/index.js', { targetFilePath: 'index.js' })
                        ],
                        sideEffectsField: false
                    }
                };
            });
        }
    };
}
