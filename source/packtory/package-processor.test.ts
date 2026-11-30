import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { Maybe } from 'true-myth';
import { publishedReleaseArtifactsFixture } from '../test-libraries/published-release-artifact-fixtures.ts';
import { noPublication } from '../bundle-emitter/publication-outcome.ts';
import type { EliminationInput } from '../dead-code-eliminator/analyzed-bundle.ts';
import {
    createAnalyzedBundle,
    createBuildAndPublishOptions,
    createLinkedBundle,
    createProcessor,
    createResolveOptions,
    createTransferableFile,
    createVersionedBundle,
    getCallArguments
} from '../test-libraries/package-processor-test-support.ts';
import type { PackageProcessor } from './package-processor.ts';
import type { DetermineVersionAndPublishOptions } from './package-publication-options.ts';

function createDetermineVersionAndPublishOptions(): DetermineVersionAndPublishOptions {
    return {
        analyzedBundle: createAnalyzedBundle(),
        buildOptions: createBuildAndPublishOptions(),
        stage: false
    };
}

async function tryBuildAndPublishDefault(
    processor: PackageProcessor
): ReturnType<PackageProcessor['tryBuildAndPublish']> {
    return processor.tryBuildAndPublish(createDetermineVersionAndPublishOptions());
}

suite('package-processor', function () {
    test('resolveAndLink() emits progress events and links the resolved bundle with all dependency bundles', async function () {
        const linkedBundle = createLinkedBundle();
        const resolve = fake.resolves({
            name: 'package-a',
            contents: [],
            roots: { main: { javaScript: createTransferableFile('/entry.js') } } as const,
            surface: { mode: 'implicit', defaultModuleRoot: 'main' } as const,
            externalDependencies: new Map()
        });
        const linkBundle = fake.resolves(linkedBundle);
        const { processor, emit } = createProcessor({ resolve, linkBundle });

        const options = createResolveOptions();
        const result = await processor.resolveAndLink(options);

        assert.strictEqual(result, linkedBundle);
        assert.deepStrictEqual(resolve.firstCall.args, [ options, [] ]);
        assert.deepStrictEqual(linkBundle.firstCall.args, [
            {
                bundle: {
                    name: 'package-a',
                    contents: [],
                    roots: { main: { javaScript: createTransferableFile('/entry.js') } },
                    surface: { mode: 'implicit', defaultModuleRoot: 'main' },
                    externalDependencies: new Map()
                },
                bundleDependencies: options.bundleDependencies,
                bundlePeerDependencies: options.bundlePeerDependencies
            }
        ]);
        assert.deepStrictEqual(getCallArguments(emit), [
            [ 'resolving', { packageName: 'package-a' } ],
            [ 'linking', { packageName: 'package-a' } ]
        ]);
    });

    test('build() resolves, links, runs the dead-code eliminator, and forwards to versionManager.addVersion()', async function () {
        const linkedBundle = createLinkedBundle();
        const linkBundle = fake.resolves(linkedBundle);
        const addVersion = fake.returns(createVersionedBundle());
        const { processor, addVersion: addVersionSpy } = createProcessor({ linkBundle, addVersion });

        const result = await processor.build({
            ...createBuildAndPublishOptions(),
            version: '3.4.5'
        });

        assert.strictEqual(result.packageManifest.version, '1.2.3');
        assert.deepStrictEqual(addVersionSpy.firstCall.args, [
            {
                bundle: { ...linkedBundle, contents: [], sideEffectsField: undefined },
                version: '3.4.5',
                mainPackageManifest: { type: 'module', dependencies: { dependency: '^1.0.0' } },
                bundleDependencies: [ createVersionedBundle('bundle-dependency', '1.0.0') ],
                bundlePeerDependencies: [ createVersionedBundle('peer-dependency', '2.0.0') ],
                additionalPackageManifestAttributes: { publishConfig: { access: 'public' } },
                allowMutableSpecifiers: []
            }
        ]);
    });

    test('build() forwards deadCodeElimination settings to the eliminator', async function () {
        const eliminate = fake(async function (input: EliminationInput) {
            return {
                ...createLinkedBundle(),
                contents: [],
                sideEffectsField: undefined,
                transformationsEnabledFlag: input.deadCodeElimination.enabled
            };
        });
        const { processor } = createProcessor({ eliminate });
        const deadCodeElimination = { enabled: false, pureImports: [ { from: 'builder-library' } ] } as const;

        await processor.build({
            ...createBuildAndPublishOptions(),
            version: '1.0.0',
            deadCodeElimination
        });

        assert.partialDeepStrictEqual(eliminate.firstCall.args[0], {
            entryPointFilePaths: new Set([ 'entry.js' ]),
            deadCodeElimination
        });
    });

    test('build() enables transformations by default when deadCodeElimination is not configured', async function () {
        const eliminate = fake.resolves(createAnalyzedBundle());
        const { processor } = createProcessor({ eliminate });

        await processor.build({ ...createBuildAndPublishOptions(), version: '1.0.0' });

        assert.partialDeepStrictEqual(eliminate.firstCall.args[0], {
            entryPointFilePaths: new Set([ 'entry.js' ]),
            deadCodeElimination: { enabled: true, pureImports: [] }
        });
    });

    test('tryBuildAndPublish() returns already-published when the emitted bundle already matches the latest version', async function () {
        const versionedBundle = createVersionedBundle('package-a', '0.0.0');
        const checkBundleAlreadyPublished = fake.resolves({
            alreadyPublishedAsLatest: true,
            previousReleaseArtifacts: publishedReleaseArtifactsFixture({
                version: '0.0.0',
                gitHead: undefined,
                files: []
            })
        });
        const { processor, increaseVersion, emit } = createProcessor({
            addVersion: fake.returns(versionedBundle),
            checkBundleAlreadyPublished
        });

        const result = await processor.tryBuildAndPublish({
            analyzedBundle: createAnalyzedBundle(),
            buildOptions: createBuildAndPublishOptions(),
            stage: false
        });

        assert.deepStrictEqual(result, {
            bundle: versionedBundle,
            status: 'already-published',
            publication: noPublication,
            extraFiles: [],
            previousReleaseArtifacts: publishedReleaseArtifactsFixture({
                version: '0.0.0',
                gitHead: undefined,
                files: []
            })
        });
        assert.strictEqual(increaseVersion.callCount, 0);
        assert.deepStrictEqual(checkBundleAlreadyPublished.firstCall.args, [
            {
                bundle: versionedBundle,
                registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
                extraFiles: []
            }
        ]);
        assert.deepStrictEqual(getCallArguments(emit), [ [ 'building', {
            packageName: 'package-a',
            version: '0.0.0'
        } ] ]);
    });

    test('tryBuildAndPublish() rebuilds with an increased version for the first publish', async function () {
        const initialBundle = createVersionedBundle('package-a', '0.0.0');
        const rebuiltBundle = createVersionedBundle('package-a', '0.0.1');
        const determineCurrentVersion = fake.resolves(Maybe.nothing());
        const { processor, emit } = createProcessor({
            determineCurrentVersion,
            addVersion: fake.returns(initialBundle),
            increaseVersion: fake.returns(rebuiltBundle)
        });

        const result = await tryBuildAndPublishDefault(processor);

        assert.deepStrictEqual(result, {
            bundle: rebuiltBundle,
            status: 'initial-version',
            publication: noPublication,
            extraFiles: [],
            previousReleaseArtifacts: Maybe.nothing()
        });
        assert.deepStrictEqual(determineCurrentVersion.firstCall.args, [
            {
                name: 'package-a',
                registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
                stage: false,
                versioning: { automatic: true }
            }
        ]);
        assert.deepStrictEqual(getCallArguments(emit), [
            [ 'building', { packageName: 'package-a', version: '0.0.0' } ],
            [ 'rebuilding', { packageName: 'package-a', version: '0.0.0' } ]
        ]);
    });
});
