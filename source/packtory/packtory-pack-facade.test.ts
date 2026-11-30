import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { fakeCheckRunner } from '../test-libraries/check-fixtures.ts';
import {
    linkedBundle,
    versionedBundleWithManifest,
    type BundleFixtureLinkedBundle,
    type BundleFixtureVersionedBundleWithManifest
} from '../test-libraries/bundle-fixtures.ts';
import { createTestEliminator } from '../test-libraries/eliminator-fixtures.ts';
import { buildDependenciesWith } from '../test-libraries/packtory-pack-test-support.ts';
import { createTestProgressBroadcaster, getErrorResult, getOkResult } from '../test-libraries/result-helpers.ts';
import { createPacktory, type Packtory } from './packtory.ts';
import { createScheduler } from './scheduler.ts';

type PackageEntry = {
    readonly name: string;
    readonly roots: { readonly main: { readonly javaScript: string; }; };
};

type ResolveInput = {
    readonly name: string;
};

type AddVersionInput = {
    readonly bundle: { readonly name: string; };
};

type PackEmitterInput = {
    readonly bundle: unknown;
    readonly format: string;
    readonly extraFiles: readonly unknown[];
    readonly outputPath: string;
    readonly vendorEntries: readonly unknown[];
};

type PackAllFacadeFixture = {
    readonly packEmitterPack: SinonSpy;
    readonly packtory: Packtory;
};

const packageEntries: readonly PackageEntry[] = [
    { name: 'package-a', roots: { main: { javaScript: 'package-a/index.js' } } },
    { name: 'package-b', roots: { main: { javaScript: 'package-b/index.js' } } }
];

function createConfiguration(): Record<string, unknown> {
    return {
        commonPackageSettings: {
            sourcesFolder: '/source',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' }
        },
        packages: packageEntries
    };
}

function createLinkedBundle(name: string): BundleFixtureLinkedBundle {
    return linkedBundle({
        name,
        contents: [],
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

function createVersionedBundle(name: string): BundleFixtureVersionedBundleWithManifest {
    return versionedBundleWithManifest({
        name,
        version: '1.0.0',
        packageManifest: { name, version: '1.0.0' },
        manifestFile: { filePath: 'package.json', content: '{}', isExecutable: false }
    });
}

function packOutputPaths(packEmitterPack: SinonSpy): readonly string[] {
    return packEmitterPack.args.map(function (call) {
        const options = call[0] as PackEmitterInput;
        return options.outputPath;
    });
}

function firstPackEmitterInput(packEmitterPack: SinonSpy): PackEmitterInput {
    return packEmitterPack.firstCall.args[0] as PackEmitterInput;
}

function createPacktoryForPackAll(packEmitterPack: SinonSpy = fake.resolves(undefined)): PackAllFacadeFixture {
    const resolveAndLink = fake(async function (options: ResolveInput) {
        return createLinkedBundle(options.name);
    });
    const progressBroadcaster = createTestProgressBroadcaster();
    const addVersion = fake(function (input: AddVersionInput) {
        return createVersionedBundle(input.bundle.name);
    });
    const packDependencies = buildDependenciesWith(addVersion, packEmitterPack);
    return {
        packEmitterPack,
        packtory: createPacktory({
            async withAnalysisInputs(analyze) {
                return analyze();
            },
            inspectSymbols: createTestEliminator().inspectSymbolGenerations,
            packageProcessor: {
                resolveAndLink,
                resolveAndLinkWithPromotedDeclarationCompanions: resolveAndLink,
                tryBuildAndPublish: fake.rejects(new Error('unused publish')),
                buildAndPublish: fake.rejects(new Error('unused publish')),
                publishPreparedPackage: fake.rejects(new Error('unused publish')),
                build: fake.rejects(new Error('unused build'))
            },
            scheduler: createScheduler({ progressBroadcastProvider: progressBroadcaster.provider }),
            deadCodeEliminator: createTestEliminator(),
            progressBroadcaster,
            artifactsBuilder: { collectContents: fake.returns([]) },
            ...packDependencies,
            repositoryFolder: '/',
            runChecks: fakeCheckRunner(),
            versionManager: {
                ...packDependencies.versionManager,
                addVersionWithSurface: fake.throws(new Error('unused check package build')),
                increaseVersion: fake.throws(new Error('unused version increase'))
            },
            async readCurrentGitHead() {
                return undefined;
            }
        })
    };
}

suite('packtory pack facade', function () {
    test('packPackage() returns config issues when the config is invalid', async function () {
        const { packtory } = createPacktoryForPackAll();

        const { result } = await packtory.packPackage(
            { invalid: true },
            {
                packageName: 'package-a',
                format: 'tar',
                outputPath: '/out/package-a.tgz',
                version: '1.0.0',
                vendorDependencies: false
            }
        );

        const error = getErrorResult(result, 'Expected packPackage() should fail but it did not');
        assert.strictEqual(error.type, 'configuration');
    });

    test('packPackage() emits the requested package artifact on success', async function () {
        const packEmitterPack = fake.resolves(undefined);
        const { packtory } = createPacktoryForPackAll(packEmitterPack);

        const { result } = await packtory.packPackage(
            createConfiguration(),
            {
                packageName: 'package-a',
                format: 'tar',
                outputPath: '/out/package-a.tgz',
                version: '1.0.0',
                vendorDependencies: false
            }
        );

        getOkResult(result, 'Expected packPackage() should succeed');
        assert.deepStrictEqual(firstPackEmitterInput(packEmitterPack), {
            bundle: createVersionedBundle('package-a'),
            format: 'tar',
            outputPath: '/out/package-a.tgz',
            vendorEntries: [],
            extraFiles: []
        });
    });

    test('packAllPackages() returns config issues when the config is invalid', async function () {
        const { packtory } = createPacktoryForPackAll();

        const { result } = await packtory.packAllPackages(
            { invalid: true },
            { outputPath: '/out', version: '1.0.0', vendorDependencies: false }
        );

        const error = getErrorResult(result, 'Expected packAllPackages() should fail but it did not');
        assert.strictEqual(error.type, 'configuration');
    });

    test('packAllPackages() emits every package folder on success', async function () {
        const packEmitterPack = fake.resolves(undefined);
        const { packtory } = createPacktoryForPackAll(packEmitterPack);

        const { result } = await packtory.packAllPackages(
            createConfiguration(),
            { outputPath: '/out', version: '1.0.0', vendorDependencies: false }
        );

        assert.deepStrictEqual(
            getOkResult(result, 'Expected packAllPackages() should succeed'),
            { packageNames: [ 'package-a', 'package-b' ] }
        );
        assert.deepStrictEqual(
            packOutputPaths(packEmitterPack),
            [ '/out/package-a', '/out/package-b' ]
        );
    });
});
