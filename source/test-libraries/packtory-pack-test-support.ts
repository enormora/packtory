import assert from 'node:assert';
import { isDefined, pickBy } from 'remeda';
import { fake, type SinonSpy } from 'sinon';
import { Result } from 'true-myth';
import {
    validateConfigurationWithoutRegistry,
    type ValidConfigurationWithoutRegistryResult
} from '../configuration/validation.ts';
import {
    createRunPackValidated,
    type BatchPackDependencies,
    type InternalPackFailure,
    type PackOptions,
    type SinglePackagePackDependencies
} from '../packtory/packtory-pack.ts';
import type { InternalResolveAndLinkFailure } from '../packtory/packtory-results.ts';
import type { ResolvedPackage } from '../packtory/resolved-package.ts';
import {
    analyzedBundle,
    analyzedBundleResource,
    externalDependencyAtPaths,
    linkedBundle,
    type BundleFixtureLinkedBundle,
    versionedBundleWithManifest
} from './bundle-fixtures.ts';
import { createFakeFileManager, type FakeFileManager } from './fake-file-manager.ts';

export function validatedWithPackages(packageNames: readonly string[]): ValidConfigurationWithoutRegistryResult {
    const configuration = validateConfigurationWithoutRegistry({
        packages: packageNames.map(function (name) {
            return { name, roots: { main: { javaScript: 'index.js' } } };
        }),
        commonPackageSettings: {
            sourcesFolder: '/repo',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' }
        }
    });
    assert.ok(configuration.isOk);
    return configuration.value;
}

export function validatePackFixtureConfiguration(): ValidConfigurationWithoutRegistryResult {
    return validatedWithPackages([ 'package-a' ]);
}

type PackRunDependencies = BatchPackDependencies & SinglePackagePackDependencies;

type PackFixtureDependencies = PackRunDependencies & { readonly fileManager: FakeFileManager; };

type AddVersion = PackRunDependencies['versionManager']['addVersion'];
type VersionedPackBundle = ReturnType<AddVersion>;

export function packBundle(
    packageManifest: VersionedPackBundle['packageManifest'],
    contents: VersionedPackBundle['contents'] = []
): VersionedPackBundle {
    return {
        ...versionedBundleWithManifest({
            name: packageManifest.name,
            version: packageManifest.version,
            manifestFile: { content: JSON.stringify(packageManifest), isExecutable: false, filePath: 'package.json' },
            peerDependencies: pickBy(packageManifest.peerDependencies ?? {}, isDefined),
            contents
        }),
        packageManifest
    };
}

type NamedBundle = Pick<BundleFixtureLinkedBundle, 'name'>;

export type ResolvedPackageOverrides = {
    readonly name?: string;
    readonly bundleDependencies?: readonly NamedBundle[];
    readonly bundlePeerDependencies?: readonly NamedBundle[];
    readonly externalDependencyNames?: readonly string[];
    readonly bundleDependencyNames?: readonly string[];
    readonly mainPackageManifest?: ResolvedPackage['resolveOptions']['mainPackageManifest'];
    readonly sourcesFolder?: string;
    readonly contents?: ResolvedPackage['analyzedBundle']['contents'];
};

type VendorEntryFixture = {
    readonly sourceAbsolutePath: string;
    readonly sourcePackageRootPath: string;
    readonly targetRelativePath: string;
    readonly isExecutable: boolean;
};

type DependencyOverrides = {
    readonly fileManager?: FakeFileManager;
    readonly versionedBundle?: VersionedPackBundle;
    readonly resolveResult?: Result<readonly ResolvedPackage[], InternalResolveAndLinkFailure>;
    readonly materializerSpy?: SinonSpy;
    readonly vendorEntries?: readonly VendorEntryFixture[];
};

export type CreatedDependencies = {
    readonly dependencies: PackRunDependencies;
    readonly fileManager?: FakeFileManager | undefined;
    readonly fakes: RunPackDependenciesFakes;
};

type AddVersionInput = {
    readonly bundle: { readonly name: string; };
};

export type PackEmitterInput = {
    readonly bundle: { readonly manifestFile: { readonly content: string; }; };
    readonly extraFiles: readonly { readonly filePath: string; readonly content: string; }[];
    readonly format: string;
    readonly outputPath: string;
    readonly vendorEntries: readonly unknown[];
};

export const baseOptions: PackOptions = {
    packageName: 'package-a',
    format: 'zip',
    outputPath: '/out/package-a.zip',
    version: '0.0.0',
    vendorDependencies: false
};

function valueOrFallback<TValue>(value: TValue | undefined, fallback: TValue): TValue {
    return value ?? fallback;
}

export function makeResolvedPackage(overrides: ResolvedPackageOverrides = {}): ResolvedPackage {
    const externalDependencies = new Map(
        valueOrFallback(overrides.externalDependencyNames, []).map(function (name) {
            return [ name, externalDependencyAtPaths(name, [ '/x' ]) ];
        })
    );
    const linkedBundleDependencies = new Map(
        valueOrFallback(overrides.bundleDependencyNames, []).map(function (name) {
            return [ name, externalDependencyAtPaths(name, [ '/x' ]) ];
        })
    );
    const packageName = valueOrFallback(overrides.name, 'package-a');
    return {
        analyzedBundle: analyzedBundle({
            name: packageName,
            contents: valueOrFallback(overrides.contents, []),
            externalDependencies,
            linkedBundleDependencies
        }),
        resolveOptions: {
            name: packageName,
            includeSourceMapFiles: false,
            additionalFiles: [],
            additionalChangelogSourceFiles: { packageFiles: [], sharedFiles: [] },
            mainPackageManifest: valueOrFallback(overrides.mainPackageManifest, { type: 'module' }),
            additionalPackageManifestAttributes: {},
            allowMutableSpecifiers: [],
            bundleDependencies: (overrides.bundleDependencies ?? []).map(function ({ name }) {
                return linkedBundle({ name });
            }),
            bundlePeerDependencies: (overrides.bundlePeerDependencies ?? []).map(function ({ name }) {
                return linkedBundle({ name });
            }),
            roots: { main: { javaScript: 'index.js' } },
            surface: { mode: 'implicit', defaultModuleRoot: 'main' },
            sourcesFolder: valueOrFallback(overrides.sourcesFolder, '/repo')
        }
    };
}

type RunPackDependenciesFakes = {
    readonly versionManagerAddVersion: SinonSpy;
    readonly packEmitterPack: SinonSpy;
    readonly resolveAndLinkAll: SinonSpy;
};

export function createDependencies(overrides: DependencyOverrides): CreatedDependencies {
    const versionedBundle = overrides.versionedBundle ?? packBundle({
        name: 'package-a',
        version: '0.0.0',
        dependencies: { left: '1.0.0' },
        peerDependencies: { right: '1.0.0' }
    });
    const versionManagerAddVersion = fake.returns(versionedBundle);
    const packEmitterPack = fake.resolves(undefined);
    const versionManager = { addVersion: versionManagerAddVersion };
    const packEmitter = { pack: packEmitterPack };
    const fileManager = overrides.fileManager ?? createFakeFileManager({
        simulatedCheckReadabilityResponses: [
            { value: { isReadable: false } },
            { value: { isReadable: false } },
            { value: { isReadable: false } },
            { value: { isReadable: false } }
        ]
    });
    const resolveAndLinkAll = fake.resolves(overrides.resolveResult ?? Result.ok([ makeResolvedPackage() ]));
    const materializeExternals = overrides.materializerSpy ??
        fake.resolves(
            Result.ok({
                entries: overrides.vendorEntries ?? [],
                packageNames: [],
                peerRequirements: new Map<string, readonly string[]>()
            })
        );
    const vendorMaterializer = {
        createSession() {
            return { materializeExternals };
        },
        materializeExternals
    };
    return {
        dependencies: { versionManager, packEmitter, vendorMaterializer, fileManager },
        fileManager,
        fakes: { versionManagerAddVersion, packEmitterPack, resolveAndLinkAll }
    };
}

export function expectError<TValue>(result: Result<TValue, InternalPackFailure>): InternalPackFailure {
    if (result.isOk) {
        assert.fail('expected Err result');
    }
    return result.error;
}

export function buildDependenciesWith(
    addVersion: AddVersion,
    pack: PackRunDependencies['packEmitter']['pack'],
    materializerOverride?: SinonSpy
): PackFixtureDependencies {
    const materializeExternals = materializerOverride ?? fake.resolves(
        Result.ok({ entries: [], packageNames: [], peerRequirements: new Map() })
    );
    return {
        versionManager: { addVersion },
        packEmitter: { pack },
        vendorMaterializer: {
            createSession() {
                return { materializeExternals };
            },
            materializeExternals
        },
        fileManager: createFakeFileManager({
            simulatedCheckReadabilityResponses: [
                { value: { isReadable: false } },
                { value: { isReadable: false } },
                { value: { isReadable: false } },
                { value: { isReadable: false } }
            ]
        })
    };
}

function makeBareVersionedBundle(name: string): VersionedPackBundle {
    return packBundle({ name, version: '0.0.0' });
}

export async function runVendorAndExpectExtraFiles(
    runPack: ReturnType<typeof createRunPackValidated>,
    resolveAndLinkAll: SinonSpy,
    packEmitterPack: SinonSpy
): Promise<readonly { readonly filePath: string; readonly content: string; }[]> {
    const result = await runPack(
        validatePackFixtureConfiguration(),
        { ...baseOptions, vendorDependencies: true },
        resolveAndLinkAll
    );
    assert.deepStrictEqual(result.isOk ? result.value : 'errored', undefined);
    const emitOptions = packEmitterPack.firstCall.args[0] as {
        readonly extraFiles: readonly { readonly filePath: string; readonly content: string; }[];
    };
    return emitOptions.extraFiles;
}

type PackClosureScenario = {
    readonly runPack: ReturnType<typeof createRunPackValidated>;
    readonly resolveAndLinkAll: SinonSpy;
    readonly packEmitterPack: SinonSpy;
};

export function createTransitiveBundleClosureScenario(): PackClosureScenario {
    const versionedTarget = makeBareVersionedBundle('package-a');
    const versionedShared = packBundle({ name: 'shared', version: '0.0.0' }, [
        analyzedBundleResource('/index.js', { content: 'export const x = 1;' })
    ]);
    const versionedTooling = packBundle({ name: 'tooling', version: '0.0.0' }, [
        analyzedBundleResource('/lib.js', { content: 'export const y = 2;' })
    ]);
    const lookup = new Map<string, VersionedPackBundle>([
        [ 'package-a', versionedTarget ],
        [ 'shared', versionedShared ],
        [ 'tooling', versionedTooling ]
    ]);
    const addVersion = fake(function (options: AddVersionInput) {
        return lookup.get(options.bundle.name) ?? versionedTarget;
    });
    const packEmitterPack = fake.resolves(undefined);
    const resolveAndLinkAll = fake.resolves(Result.ok([
        makeResolvedPackage({ bundleDependencyNames: [ 'shared' ] }),
        makeResolvedPackage({ name: 'shared', bundleDependencyNames: [ 'tooling' ] }),
        makeResolvedPackage({ name: 'tooling' })
    ]));
    return {
        runPack: createRunPackValidated(buildDependenciesWith(addVersion, packEmitterPack)),
        resolveAndLinkAll,
        packEmitterPack
    };
}

export function createDeduplicatedBundleClosureScenario(): PackClosureScenario {
    const versionedBundle = makeBareVersionedBundle('package-a');
    const versionedShared = makeBareVersionedBundle('shared');
    const versionedLeftAndRight: VersionedPackBundle = {
        ...versionedShared,
        contents: [ analyzedBundleResource('/index.js', { content: 'export {};' }) ]
    };
    const lookup = new Map<string, VersionedPackBundle>([
        [ 'package-a', versionedBundle ],
        [ 'left', { ...versionedLeftAndRight, name: 'left' } ],
        [ 'right', { ...versionedLeftAndRight, name: 'right' } ],
        [ 'shared', versionedShared ]
    ]);
    const addVersion = fake(function (options: AddVersionInput) {
        return lookup.get(options.bundle.name) ?? versionedBundle;
    });
    const packEmitterPack = fake.resolves(undefined);
    const resolveAndLinkAll = fake.resolves(Result.ok([
        makeResolvedPackage({ bundleDependencyNames: [ 'left', 'right' ] }),
        makeResolvedPackage({ name: 'left', bundleDependencyNames: [ 'shared' ] }),
        makeResolvedPackage({ name: 'right', bundleDependencyNames: [ 'shared' ] }),
        makeResolvedPackage({ name: 'shared' })
    ]));
    return {
        runPack: createRunPackValidated(buildDependenciesWith(addVersion, packEmitterPack)),
        resolveAndLinkAll,
        packEmitterPack
    };
}

export function sortedFilePaths(extraFiles: readonly { readonly filePath: string; }[]): readonly string[] {
    return extraFiles
        .map(function (entry) {
            return entry.filePath;
        })
        .toSorted(function (leftPath, rightPath) {
            return leftPath.localeCompare(rightPath);
        });
}

export function packEmitterInput(packEmitterPack: SinonSpy): PackEmitterInput {
    return packEmitterPack.firstCall.args[0] as PackEmitterInput;
}

export function packEmitterOutputPaths(packEmitterPack: SinonSpy): readonly string[] {
    return packEmitterPack.args.map(function (call) {
        const input = call[0] as PackEmitterInput;
        return input.outputPath;
    });
}
