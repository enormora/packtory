import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { Maybe } from 'true-myth';
import {
    createAnalyzedBundle,
    createBuildAndPublishOptions,
    createProcessor,
    createVersionedBundle
} from '../../test-libraries/package-processor-test-support.ts';
import type { BuildAndPublishOptions } from '../map-configuration.ts';
import type { DetermineVersionAndPublishOptions } from '../package-publication-options.ts';
import type { BuildAndPublishResult } from '../package-publication.ts';

type VersionedBundleInput = { readonly version: string; };
type VersionedBundleBuilder = {
    readonly addVersion: SinonSpy;
    readonly versions: readonly string[];
};

function publishedArtifacts(): BuildAndPublishResult['previousReleaseArtifacts'] {
    return Maybe.just({
        version: '1.2.3',
        publishedAt: undefined,
        gitHead: 'published-head',
        files: []
    });
}

function tryBuildOptions(versioning: BuildAndPublishOptions['versioning']): DetermineVersionAndPublishOptions {
    return {
        analyzedBundle: createAnalyzedBundle(),
        buildOptions: { ...createBuildAndPublishOptions(), versioning },
        stage: false
    };
}

function versionedBundleBuilder(): VersionedBundleBuilder {
    const versions: string[] = [];
    const addVersion = fake(function (input: VersionedBundleInput) {
        versions.push(input.version);
        return createVersionedBundle('package-a', input.version);
    });
    return { addVersion, versions };
}

suite('package-processor publish provider versioning', function () {
    test('checks provider-versioned packages at the current version before asking for a bump', async function () {
        const provideVersion = fake.returns('1.2.4');
        const currentVersionedBundle = createVersionedBundle();
        const addVersion = fake.returns(currentVersionedBundle);
        const checkBundleAlreadyPublished = fake.resolves({
            alreadyPublishedAsLatest: true,
            previousReleaseArtifacts: publishedArtifacts()
        });
        const { processor, determineCurrentVersion } = createProcessor({
            determineCurrentVersion: fake.resolves(Maybe.just('1.2.3')),
            addVersion,
            checkBundleAlreadyPublished
        });

        const result = await processor.tryBuildAndPublish(tryBuildOptions({ automatic: false, provideVersion }));

        assert.deepStrictEqual(
            [ result.status, result.bundle.version, provideVersion.callCount, addVersion.callCount ],
            [ 'already-published', '1.2.3', 0, 1 ]
        );
        assert.deepStrictEqual(checkBundleAlreadyPublished.firstCall.args, [ {
            bundle: currentVersionedBundle,
            registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
            extraFiles: []
        } ]);
        assert.strictEqual(determineCurrentVersion.callCount, 1);
    });

    test('asks the provider for a new version when current artifacts changed', async function () {
        const provideVersion = fake.returns('1.2.4');
        const { addVersion, versions } = versionedBundleBuilder();
        const { processor, determineCurrentVersion } = createProcessor({
            determineCurrentVersion: fake.resolves(Maybe.just('1.2.3')),
            addVersion,
            checkBundleAlreadyPublished: fake.resolves({
                alreadyPublishedAsLatest: false,
                previousReleaseArtifacts: publishedArtifacts()
            })
        });

        const result = await processor.tryBuildAndPublish(tryBuildOptions({ automatic: false, provideVersion }));

        assert.deepStrictEqual(
            [ result.status, result.bundle.version, provideVersion.callCount ],
            [ 'new-version', '1.2.4', 1 ]
        );
        assert.deepStrictEqual(versions, [ '1.2.3', '1.2.4' ]);
        assert.strictEqual(determineCurrentVersion.callCount, 1);
        assert.partialDeepStrictEqual(provideVersion.firstCall.args, [ { currentVersion: '1.2.3' } ]);
    });

    test('tells the provider which manifest fields differ from the published package', async function () {
        const provideVersion = fake.returns('1.2.4');
        const currentVersionedBundle = {
            ...createVersionedBundle(),
            manifestFile: {
                filePath: 'package.json' as const,
                content: '{"license":"MIT","engines":{"node":">=24"}}',
                isExecutable: false
            }
        };
        const { processor } = createProcessor({
            determineCurrentVersion: fake.resolves(Maybe.just('1.2.3')),
            addVersion: fake.returns(currentVersionedBundle),
            checkBundleAlreadyPublished: fake.resolves({
                alreadyPublishedAsLatest: false,
                previousReleaseArtifacts: Maybe.just({
                    version: '1.2.3',
                    publishedAt: undefined,
                    gitHead: 'published-head',
                    files: [ {
                        filePath: 'package/package.json',
                        content: '{"license":"MIT","engines":{"node":">=22"}}',
                        isExecutable: false
                    } ]
                })
            })
        });

        await processor.tryBuildAndPublish(tryBuildOptions({ automatic: false, provideVersion }));

        assert.partialDeepStrictEqual(provideVersion.firstCall.args, [ { changedManifestFields: [ 'engines' ] } ]);
    });

    test('names every manifest field when the current version has no published artifacts', async function () {
        const provideVersion = fake.returns('1.2.4');
        const { processor } = createProcessor({
            determineCurrentVersion: fake.resolves(Maybe.just('1.2.3')),
            addVersion: fake.returns({
                ...createVersionedBundle(),
                manifestFile: { filePath: 'package.json', content: '{"license":"MIT"}', isExecutable: false }
            }),
            checkBundleAlreadyPublished: fake.resolves({
                alreadyPublishedAsLatest: false,
                previousReleaseArtifacts: Maybe.nothing()
            })
        });

        await processor.tryBuildAndPublish(tryBuildOptions({ automatic: false, provideVersion }));

        assert.partialDeepStrictEqual(provideVersion.firstCall.args, [ { changedManifestFields: [ 'license' ] } ]);
    });

    test('asks the provider directly when there is no current version to check', async function () {
        const { addVersion, versions } = versionedBundleBuilder();
        const determineCurrentVersion = fake.resolves(Maybe.nothing());
        const provideVersion = fake.returns('1.2.4');
        const versioning = {
            automatic: false as const,
            provideVersion
        };
        const { processor } = createProcessor({
            determineCurrentVersion,
            addVersion
        });

        await processor.tryBuildAndPublish(tryBuildOptions(versioning));

        assert.deepStrictEqual(versions, [ '1.2.4' ]);
        const expectedCurrentVersionLookup = [ {
            name: 'package-a',
            registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
            stage: false,
            versioning
        } ];
        assert.deepStrictEqual(
            [ determineCurrentVersion.callCount, determineCurrentVersion.firstCall.args ],
            [ 1, expectedCurrentVersionLookup ]
        );
        assert.partialDeepStrictEqual(provideVersion.firstCall.args, [
            { changedManifestFields: undefined, currentVersion: undefined }
        ]);
    });

    test('publishes the supplied initial version without applying an automatic bump', async function () {
        const { addVersion, versions } = versionedBundleBuilder();
        const provideVersion = fake.returns('2.0.0');
        const { processor } = createProcessor({
            determineCurrentVersion: fake.resolves(Maybe.nothing()),
            addVersion,
            checkBundleAlreadyPublished: fake.resolves({
                alreadyPublishedAsLatest: false,
                previousReleaseArtifacts: Maybe.nothing()
            })
        });
        const result = await processor.tryBuildAndPublish(tryBuildOptions({ automatic: false, provideVersion }));
        assert.partialDeepStrictEqual(result, { bundle: { version: '2.0.0' }, status: 'initial-version' });
        assert.deepStrictEqual(versions, [ '2.0.0' ]);
        assert.strictEqual(provideVersion.callCount, 1);
    });
});
