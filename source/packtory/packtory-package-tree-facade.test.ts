import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { fakeCheckRunner } from '../test-libraries/check-fixtures.ts';
import {
    analyzedBundleResource,
    bundleResource,
    linkedBundle,
    versionedBundleWithManifest,
    type BundleFixtureLinkedBundle,
    type BundleFixtureVersionedBundleWithManifest
} from '../test-libraries/bundle-fixtures.ts';
import { createTestEliminator } from '../test-libraries/eliminator-fixtures.ts';
import {
    createTestProgressBroadcaster,
    getErrorResult,
    getOkResult,
    type TestProgressBroadcaster
} from '../test-libraries/result-helpers.ts';
import { createPacktory, type Packtory } from './packtory.ts';
import { createScheduler } from './scheduler.ts';

type ResolvePackageInput = {
    readonly name: string;
};
type TreePacktoryFixture = {
    readonly addVersion: SinonSpy;
    readonly packtory: Packtory;
    readonly progressBroadcaster: TestProgressBroadcaster;
};

function createConfiguration(): Record<string, unknown> {
    return {
        commonPackageSettings: {
            sourcesFolder: '/source',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' }
        },
        packages: [ { name: 'package-a', roots: { main: { javaScript: 'package-a/index.js' } } } ]
    };
}

function createLinkedPackage(name: string): BundleFixtureLinkedBundle {
    return linkedBundle({
        name,
        contents: [
            {
                ...bundleResource(`/${name}/index.js`, { targetFilePath: 'index.js' }),
                isSubstituted: false
            }
        ],
        roots: {
            main: {
                javaScript: {
                    inputFilePath: `/${name}/index.js`,
                    targetFilePath: 'index.js',
                    content: '',
                    isExecutable: false
                }
            }
        }
    });
}

function createVersionedPackage(name: string): BundleFixtureVersionedBundleWithManifest {
    return versionedBundleWithManifest({
        name,
        version: '0.0.0',
        mainFile: { inputFilePath: `/${name}/index.js`, targetFilePath: 'index.js' },
        packageManifest: { name, version: '0.0.0' },
        manifestFile: { filePath: 'package.json', content: '{}' },
        contents: [ analyzedBundleResource(`/${name}/index.js`, { content: '', targetFilePath: 'index.js' }) ]
    });
}

function createTreePacktory(): TreePacktoryFixture {
    const progressBroadcaster = createTestProgressBroadcaster();
    const addVersion = fake.returns(createVersionedPackage('package-a'));
    const resolveAndLink = fake(async function (options: ResolvePackageInput) {
        progressBroadcaster.provider.emit('linkingCompleted', {
            packageName: options.name,
            rewrites: [ {
                file: `/${options.name}/index.js`,
                fromSpecifier: './sibling.js',
                toSpecifier: 'sibling',
                targetBundle: 'sibling'
            } ]
        });
        return createLinkedPackage(options.name);
    });
    const unusedPacktoryMethod = fake.rejects(new Error('unused packtory method'));

    return {
        addVersion,
        progressBroadcaster,
        packtory: createPacktory({
            async withAnalysisInputs(analyze) {
                return analyze();
            },
            inspectSymbols: createTestEliminator().inspectSymbolGenerations,
            packageProcessor: {
                resolveAndLink,
                resolveAndLinkWithPromotedDeclarationCompanions: resolveAndLink,
                tryBuildAndPublish: unusedPacktoryMethod,
                buildAndPublish: unusedPacktoryMethod,
                publishPreparedPackage: unusedPacktoryMethod,
                build: unusedPacktoryMethod
            },
            scheduler: createScheduler({ progressBroadcastProvider: progressBroadcaster.provider }),
            deadCodeEliminator: createTestEliminator(),
            progressBroadcaster,
            artifactsBuilder: { collectContents: fake.returns([]) },
            fileManager: {
                checkDirectory: fake.resolves({ exists: true, isDirectory: true }),
                checkReadability: fake.resolves({ isReadable: true }),
                readFile: fake.resolves('')
            },
            repositoryFolder: '/',
            versionManager: {
                addVersion,
                addVersionWithSurface: fake.throws(new Error('unused check package build')),
                increaseVersion: fake.throws(new Error('unused increaseVersion'))
            },
            runChecks: fakeCheckRunner(),
            packEmitter: { pack: unusedPacktoryMethod },
            vendorMaterializer: {
                createSession: fake.throws(new Error('unused vendor session')),
                materializeExternals: unusedPacktoryMethod
            },
            async readCurrentGitHead() {
                return undefined;
            }
        })
    };
}

suite('packtory package tree facade', function () {
    test('inspectPackageDependencies() returns config issues when the config is invalid', async function () {
        const { packtory } = createTreePacktory();

        const { result } = await packtory.inspectPackageDependencies({ invalid: true }, 'package-a');

        const error = getErrorResult(result, 'Expected inspectPackageDependencies() should fail but it did not');
        assert.strictEqual(error.type, 'configuration');
    });

    test('inspectPackageDependencies() returns dependency reasons for a configured package', async function () {
        const { packtory } = createTreePacktory();

        const { result } = await packtory.inspectPackageDependencies(createConfiguration(), 'package-a');

        assert.deepStrictEqual(
            getOkResult(result, 'Expected inspectPackageDependencies() should succeed'),
            { packageName: 'package-a', dependencies: [] }
        );
    });

    test('inspectPackageTree() returns config issues when the config is invalid', async function () {
        const { packtory } = createTreePacktory();

        const { result } = await packtory.inspectPackageTree({ invalid: true }, 'package-a');

        const error = getErrorResult(result, 'Expected inspectPackageTree() should fail but it did not');
        assert.strictEqual(error.type, 'configuration');
    });

    test('inspectPackageTree() returns decorated artifact entries and removes subscribers', async function () {
        const { addVersion, packtory, progressBroadcaster } = createTreePacktory();

        const { result } = await packtory.inspectPackageTree(createConfiguration(), 'package-a');

        assert.deepStrictEqual(
            getOkResult(result, 'Expected inspectPackageTree() should succeed'),
            {
                packageName: 'package-a',
                entries: [
                    {
                        path: 'package.json',
                        sizeBytes: 2,
                        kind: 'manifest',
                        status: 'generated',
                        badges: []
                    },
                    {
                        path: 'index.js',
                        sizeBytes: 0,
                        kind: 'source',
                        status: 'changed',
                        badges: [ 'import-path-rewrite' ],
                        sourcePath: '/package-a/index.js'
                    }
                ]
            }
        );
        assert.strictEqual(addVersion.callCount, 1);
        assert.strictEqual(progressBroadcaster.provider.hasSubscribers('artifactsCollected'), false);
    });
});
