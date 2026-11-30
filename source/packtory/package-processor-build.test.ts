import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import type { AnalyzedBundle } from '../dead-code-eliminator/analyzed-bundle.ts';
import type { LinkedBundle } from '../linker/linked-bundle.ts';
import type { ProgressBroadcastProvider } from '../progress/progress-broadcaster.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import {
    createAnalyzedBundle,
    createBuildAndPublishOptions,
    createLinkedBundle,
    createResolveOptions,
    createResolvedBundle,
    createVersionedBundle,
    getCallArguments
} from '../test-libraries/package-processor-test-support.ts';
import type { ResolveAndLinkOptions } from './map-configuration.ts';
import {
    createResolveAndBuildOperations,
    type ResolveAndBuildDependencies
} from './package-processor-build.ts';

type EmitArguments = Parameters<ProgressBroadcastProvider['emit']>;

type PipelineDependenciesFixture = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly addVersion: SinonSpy;
    readonly dependencies: ResolveAndBuildDependencies;
    readonly eliminate: SinonSpy;
    readonly emit: SinonSpy;
    readonly linkBundle: SinonSpy;
    readonly linkedBundle: LinkedBundle;
    readonly resolve: SinonSpy;
    readonly versionedBundle: VersionedBundleWithManifest;
};

type PipelineSpies = {
    readonly analyzedBundle: AnalyzedBundle;
    readonly addVersion: SinonSpy;
    readonly eliminate: SinonSpy;
    readonly emit: SinonSpy;
    readonly linkBundle: SinonSpy;
    readonly linkedBundle: LinkedBundle;
    readonly resolve: SinonSpy;
    readonly versionedBundle: VersionedBundleWithManifest;
};

function stubDependencies(): ResolveAndBuildDependencies {
    return {
        inspectWorkspace: fake(),
        eliminateBundle: fake.resolves(createAnalyzedBundle()),
        linker: {
            linkBundle: fake.resolves(createLinkedBundle())
        },
        progressBroadcaster: {
            emit() {
                return undefined;
            },
            hasSubscribers() {
                return false;
            }
        },
        resourceResolver: {
            resolve: fake.resolves(createResolvedBundle()),
            resolveWithPromotedDeclarations: fake.resolves(createResolvedBundle()),
            resolveWithPromotedDeclarationCompanions: fake.resolves(createResolvedBundle())
        },
        versionManager: {
            addVersion: fake.returns(createVersionedBundle())
        }
    };
}

function createPipelineSpies(): PipelineSpies {
    const linkedBundle = createLinkedBundle();
    const analyzedBundle = createAnalyzedBundle();
    const versionedBundle = createVersionedBundle();
    const eliminate = fake.resolves(analyzedBundle);
    const linkBundle = fake.resolves(linkedBundle);
    const emit = fake(function (): void {
        return undefined;
    });
    const resolve = fake.resolves(createResolvedBundle());
    const addVersion = fake.returns(versionedBundle);
    return {
        addVersion,
        eliminate,
        emit,
        linkBundle,
        linkedBundle,
        resolve,
        analyzedBundle,
        versionedBundle
    };
}

function createPipelineDependencies(
    overrides: Partial<ResolveAndBuildDependencies> = {}
): PipelineDependenciesFixture {
    const spies = createPipelineSpies();
    const dependencies: ResolveAndBuildDependencies = {
        inspectWorkspace: fake(),
        eliminateBundle: spies.eliminate,
        linker: {
            linkBundle: spies.linkBundle
        },
        progressBroadcaster: {
            emit(...emitArguments: EmitArguments) {
                spies.emit(...emitArguments);
            },
            hasSubscribers: fake(function (eventName: string) {
                return eventName === 'scanCompleted' || eventName === 'linkingCompleted';
            })
        },
        resourceResolver: {
            resolve: spies.resolve,
            resolveWithPromotedDeclarations: spies.resolve,
            resolveWithPromotedDeclarationCompanions: fake.resolves(createResolvedBundle())
        },
        versionManager: {
            addVersion: spies.addVersion
        },
        ...overrides
    };
    return {
        dependencies,
        ...spies
    };
}

suite('package-processor-build', function () {
    test('createResolveAndBuildOperations exposes the build and resolveAndLink operations', function () {
        const operations = createResolveAndBuildOperations(stubDependencies());

        assert.strictEqual(typeof operations.build, 'function');
        assert.strictEqual(typeof operations.resolveAndLink, 'function');
    });

    test('resolveAndLink resolves resources, links bundle dependencies, and emits report events', async function () {
        const fixture = createPipelineDependencies();
        const operations = createResolveAndBuildOperations(fixture.dependencies);
        const options = createResolveOptions();

        const result = await operations.resolveAndLink(options);

        assert.deepStrictEqual(result, fixture.linkedBundle);
        assert.deepStrictEqual(
            fixture.resolve.firstCall.args[0],
            options
        );
        assert.deepStrictEqual(
            fixture.linkBundle.firstCall.args[0],
            {
                bundle: createResolvedBundle(),
                bundleDependencies: options.bundleDependencies,
                bundlePeerDependencies: options.bundlePeerDependencies
            }
        );
        assert.deepStrictEqual(getCallArguments(fixture.emit), [
            [ 'resolving', { packageName: 'package-a' } ],
            [ 'scanCompleted', { packageName: 'package-a', included: [], excluded: [] } ],
            [ 'linking', { packageName: 'package-a' } ],
            [ 'linkingCompleted', { packageName: 'package-a', rewrites: [] } ]
        ]);
    });

    test('build analyzes the linked bundle and versions the analyzed output', async function () {
        const fixture = createPipelineDependencies();
        const operations = createResolveAndBuildOperations(fixture.dependencies);
        const options = { ...createBuildAndPublishOptions(), version: '1.2.3' };

        const result = await operations.build(options);

        assert.deepStrictEqual(result, fixture.versionedBundle);
        assert.deepStrictEqual(
            fixture.resolve.firstCall.args[0],
            {
                name: 'package-a',
                sourcesFolder: '/source',
                roots: { main: { javaScript: '/source/index.js' } },
                surface: { mode: 'implicit', defaultModuleRoot: 'main' },
                includeSourceMapFiles: true,
                additionalFiles: [ { inputFilePath: '/source/readme.md', targetFilePath: 'readme.md' } ],
                mainPackageManifest: options.mainPackageManifest,
                additionalChangelogSourceFiles: { packageFiles: [], sharedFiles: [] },
                additionalPackageManifestAttributes: options.additionalPackageManifestAttributes,
                allowMutableSpecifiers: options.allowMutableSpecifiers,
                bundleDependencies: options.bundleDependencies,
                bundlePeerDependencies: options.bundlePeerDependencies
            }
        );
        assert.deepStrictEqual(
            fixture.eliminate.firstCall.args[0],
            {
                bundle: createLinkedBundle(),
                entryPointFilePaths: new Set([ 'entry.js' ]),
                deadCodeElimination: { enabled: true, pureImports: [] }
            }
        );
        assert.deepStrictEqual(
            fixture.addVersion.firstCall.args[0],
            {
                bundle: fixture.analyzedBundle,
                version: '1.2.3',
                mainPackageManifest: options.mainPackageManifest,
                bundleDependencies: options.bundleDependencies,
                bundlePeerDependencies: options.bundlePeerDependencies,
                additionalPackageManifestAttributes: options.additionalPackageManifestAttributes,
                allowMutableSpecifiers: options.allowMutableSpecifiers
            }
        );
    });

    test('build passes disabled dead-code transformation settings to the eliminator', async function () {
        const fixture = createPipelineDependencies();
        const operations = createResolveAndBuildOperations(fixture.dependencies);

        await operations.build({
            ...createBuildAndPublishOptions(),
            version: '1.2.3',
            deadCodeElimination: { enabled: false }
        });

        assert.deepStrictEqual(
            fixture.eliminate.firstCall.args[0],
            {
                bundle: createLinkedBundle(),
                entryPointFilePaths: new Set([ 'entry.js' ]),
                deadCodeElimination: { enabled: false, pureImports: [] }
            }
        );
    });

    test('resolveAndLinkWithPromotedDeclarationCompanions forwards ordered companion candidates', async function () {
        const resolveWithPromotedDeclarationCompanions = fake.resolves(createResolvedBundle());
        const fixture = createPipelineDependencies({
            resourceResolver: {
                resolve: fake.resolves(createResolvedBundle()),
                resolveWithPromotedDeclarations: fake.resolves(createResolvedBundle()),
                resolveWithPromotedDeclarationCompanions
            }
        });
        const operations = createResolveAndBuildOperations(fixture.dependencies);
        const options: ResolveAndLinkOptions = {
            ...createResolveOptions(),
            roots: { main: { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' } }
        };

        await operations.resolveAndLinkWithPromotedDeclarationCompanions(
            options,
            [ [ '/source/feature.d.ts' ] ]
        );

        assert.deepStrictEqual(resolveWithPromotedDeclarationCompanions.firstCall.args, [
            options,
            [ [ '/source/feature.d.ts' ] ]
        ]);
    });
});
