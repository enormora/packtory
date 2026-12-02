import assert from 'node:assert';
import type {
    PackageConfiguration,
    PacktoryConfiguration
} from '../configuration/configuration.ts';
import {
    createBuildOptionsForPackage,
    type BuildAndPublishOptions,
    type VersionSourceResolver
} from '../packtory/map-configuration.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import {
    fooPackageConfigurationFactory,
    validConfigurationFixture,
    type FooPackageConfigurationShape
} from './configuration-fixtures.ts';
import { assertDefined } from './deep-subset-assertion.ts';

export type RunMapConfigurationOptions = {
    readonly commonPackageSettings?: PacktoryConfiguration['commonPackageSettings'];
    readonly bundleDependencies?: readonly VersionedBundleWithManifest[];
    readonly extraConfiguration?: Partial<PacktoryConfiguration>;
    readonly extraPackages?: readonly PackageConfiguration[];
    readonly resolveVersionSource?: VersionSourceResolver;
};

export function fooPackageWithAdditionalFiles(
    additionalFiles: readonly { readonly inputFilePath: string; readonly targetFilePath: string; }[]
): FooPackageConfigurationShape & {
    readonly additionalFiles: readonly { readonly inputFilePath: string; readonly targetFilePath: string; }[];
} {
    return { ...fooPackageConfigurationFactory.build(), additionalFiles };
}

export function runMapConfiguration(
    packageConfiguration: PackageConfiguration,
    options: RunMapConfigurationOptions = {}
): BuildAndPublishOptions {
    const configuration = validConfigurationFixture({
        ...options.extraConfiguration,
        ...options.commonPackageSettings === undefined ? {} : { commonPackageSettings: options.commonPackageSettings },
        packages: [ packageConfiguration, ...options.extraPackages ?? [] ]
    });
    const scheduledPackage = configuration.packageGenerations.flat().find(function (entry) {
        return entry.name === packageConfiguration.name;
    });
    assertDefined(scheduledPackage, 'Expected the configured package in the build schedule');
    const buildOptionsFor = createBuildOptionsForPackage(configuration, '/', options.resolveVersionSource);
    const bundles = new Map((options.bundleDependencies ?? []).map(function (bundle) {
        return [ bundle.name, bundle ] as const;
    }));
    function completed(dependencyNames: readonly string[]): readonly VersionedBundleWithManifest[] {
        return dependencyNames.map(function (name) {
            const bundle = bundles.get(name);
            assertDefined(bundle, `Expected completed bundle "${name}" in fixture`);
            return bundle;
        });
    }
    return buildOptionsFor(scheduledPackage, {
        get bundleDependencies() {
            return completed(scheduledPackage.bundleDependencies);
        },
        get bundlePeerDependencies() {
            return completed(scheduledPackage.bundlePeerDependencies);
        },
        get bundleDependencyClosure() {
            return completed(scheduledPackage.bundleDependencyClosureNames);
        }
    });
}

export function runMapConfigurationExpectingError(
    packageConfiguration: PackageConfiguration,
    expectedMessage: string,
    options: RunMapConfigurationOptions = {}
): void {
    try {
        runMapConfiguration(packageConfiguration, options);
        assert.fail('Expected build option mapping to fail');
    } catch (error: unknown) {
        assert.strictEqual((error as Error).message, expectedMessage);
    }
}
