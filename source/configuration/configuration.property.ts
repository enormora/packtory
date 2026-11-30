import assert from 'node:assert';
import fastCheck from 'fast-check';
import { suite, test } from 'mocha';
import { configurationToResolveAndLinkOptions, type ResolveAndLinkOptions } from '../packtory/map-configuration.ts';
import { linkedBundle, type BundleFixtureLinkedBundle } from '../test-libraries/bundle-fixtures.ts';
import type { PackageConfiguration, PackageForBuild, PacktoryConfiguration } from './configuration.ts';
import { validateConfiguration } from './validation.ts';
import { additionalPackageManifestAttributesSchema } from './additional-package-manifest-attributes-schema.ts';
import { packtoryConfigurationSchema } from './packtory-configuration-schema.ts';
import {
    isForbiddenAdditionalPackageManifestAttributeName,
    type AdditionalPackageManifestAttributes
} from './package-manifest.ts';

const packageNameArbitrary = fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}$/u);
const fileNameArbitrary = fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}$/u);
const dependencyNameArbitrary = fastCheck.stringMatching(/^[a-z][\da-z-]{0,7}$/u);
const additionalAttributeKeyArbitrary = fileNameArbitrary.filter(function (key) {
    return !isForbiddenAdditionalPackageManifestAttributeName(key);
});

type GeneratedRoot = {
    readonly javaScript: string;
    readonly declarationFile?: string | undefined;
};

type GeneratedConfigurationInput = {
    readonly packageName: string;
    readonly commonSourcesFolder: string | undefined;
    readonly packageSourcesFolder: string | undefined;
    readonly packageMainType: 'module' | undefined;
    readonly commonMainType: 'module' | undefined;
    readonly commonIncludeSourceMaps: boolean | undefined;
    readonly packageIncludeSourceMaps: boolean | undefined;
    readonly commonAdditionalAttributes: AdditionalPackageManifestAttributes;
    readonly packageAdditionalAttributes: AdditionalPackageManifestAttributes;
    readonly commonAdditionalFileName: string | undefined;
    readonly packageAdditionalFileName: string | undefined;
    readonly entryBaseName: string;
    readonly declarationBaseName: string | undefined;
    readonly dependencyNames: readonly string[];
};

type CommonPackageSettings = NonNullable<PacktoryConfiguration['commonPackageSettings']>;

function createRoot(javaScriptBaseName: string, declarationBaseName: string | undefined): GeneratedRoot {
    return declarationBaseName === undefined
        ? { javaScript: `${javaScriptBaseName}.js` }
        : { javaScript: `${javaScriptBaseName}.js`, declarationFile: `${declarationBaseName}.d.ts` };
}

function hasEntries(record: Readonly<Record<string, unknown>>): boolean {
    return Object.keys(record).length > 0;
}

function additionalFilesFor(baseName: string | undefined, extension: string): CommonPackageSettings {
    return {
        additionalFiles: baseName === undefined
            ? undefined
            : [
                {
                    inputFilePath: `${baseName}.${extension}`,
                    targetFilePath: `${baseName}.${extension}`
                }
            ]
    };
}

function additionalAttributesFor(attributes: AdditionalPackageManifestAttributes): CommonPackageSettings {
    return {
        additionalPackageManifestAttributes: hasEntries(attributes)
            ? attributes
            : undefined
    };
}

function commonPackageSettingsFor(configuration: GeneratedConfigurationInput): CommonPackageSettings {
    return {
        publishSettings: { access: 'public' },
        sourcesFolder: configuration.commonSourcesFolder,
        mainPackageManifest: configuration.commonMainType === undefined
            ? undefined
            : { type: configuration.commonMainType },
        includeSourceMapFiles: configuration.commonIncludeSourceMaps,
        ...additionalFilesFor(configuration.commonAdditionalFileName, 'txt'),
        ...additionalAttributesFor(configuration.commonAdditionalAttributes)
    };
}

function packageSettingsFor(configuration: GeneratedConfigurationInput): CommonPackageSettings {
    return {
        sourcesFolder: configuration.packageSourcesFolder,
        mainPackageManifest: configuration.packageMainType === undefined
            ? undefined
            : { type: configuration.packageMainType },
        includeSourceMapFiles: configuration.packageIncludeSourceMaps,
        ...additionalFilesFor(configuration.packageAdditionalFileName, 'md'),
        ...additionalAttributesFor(configuration.packageAdditionalAttributes)
    };
}

function primaryPackageFor(configuration: GeneratedConfigurationInput): PackageConfiguration {
    return {
        name: configuration.packageName,
        roots: { main: createRoot(configuration.entryBaseName, configuration.declarationBaseName) },
        ...packageSettingsFor(configuration),
        bundleDependencies: configuration.dependencyNames.length > 0 ? configuration.dependencyNames : undefined
    };
}

function dependencyPackageFor(
    configuration: GeneratedConfigurationInput,
    dependencyName: string
): PackageConfiguration {
    return {
        name: dependencyName,
        roots: { main: { javaScript: `${dependencyName}.js` } },
        sourcesFolder: configuration.commonSourcesFolder ?? configuration.packageSourcesFolder ?? 'source',
        mainPackageManifest: { type: 'module' }
    };
}

function generatedConfigurationFor(configuration: GeneratedConfigurationInput): PacktoryConfiguration {
    return {
        registrySettings: { authentication: { type: 'bearer-token', token: 'token' } },
        commonPackageSettings: commonPackageSettingsFor(configuration),
        packages: [
            primaryPackageFor(configuration),
            ...configuration.dependencyNames.map(function (dependencyName) {
                return dependencyPackageFor(configuration, dependencyName);
            })
        ]
    };
}

const additionalAttributesArbitrary = fastCheck
    .dictionary(additionalAttributeKeyArbitrary, fastCheck.jsonValue(), { maxKeys: 2 })
    .map(function (attributes) {
        return additionalPackageManifestAttributesSchema.parse(attributes);
    });

const validConfigurationArbitrary = fastCheck
    .record({
        packageName: packageNameArbitrary,
        commonSourcesFolder: fastCheck.option(fastCheck.stringMatching(/^[a-z][\d/a-z-]{0,12}$/u), { nil: undefined }),
        packageSourcesFolder: fastCheck.option(fastCheck.stringMatching(/^[a-z][\d/a-z-]{0,12}$/u), { nil: undefined }),
        packageMainType: fastCheck.option(fastCheck.constant<'module'>('module'), { nil: undefined }),
        commonMainType: fastCheck.option(fastCheck.constant<'module'>('module'), { nil: undefined }),
        commonIncludeSourceMaps: fastCheck.option(fastCheck.boolean(), { nil: undefined }),
        packageIncludeSourceMaps: fastCheck.option(fastCheck.boolean(), { nil: undefined }),
        commonAdditionalAttributes: additionalAttributesArbitrary,
        packageAdditionalAttributes: additionalAttributesArbitrary,
        commonAdditionalFileName: fastCheck.option(fileNameArbitrary, { nil: undefined }),
        packageAdditionalFileName: fastCheck.option(fileNameArbitrary, { nil: undefined }),
        entryBaseName: fileNameArbitrary,
        declarationBaseName: fastCheck.option(fileNameArbitrary, { nil: undefined }),
        dependencyNames: fastCheck.uniqueArray(dependencyNameArbitrary, { maxLength: 2 })
    })
    .filter(function (configuration: GeneratedConfigurationInput) {
        return (
            (configuration.commonSourcesFolder !== undefined || configuration.packageSourcesFolder !== undefined) &&
            (configuration.commonMainType !== undefined || configuration.packageMainType !== undefined) &&
            configuration.dependencyNames.every(function (dependencyName) {
                return dependencyName !== configuration.packageName;
            })
        );
    })
    .map(generatedConfigurationFor);

function namesOf(configuration: PacktoryConfiguration): readonly string[] {
    return configuration.packages.map(function (entry) {
        return entry.name;
    });
}

function rootsOf(configuration: PacktoryConfiguration): readonly PackageConfiguration['roots'][] {
    return configuration.packages.map(function (entry) {
        return entry.roots;
    });
}

function sourcesFoldersOf(configuration: PacktoryConfiguration): readonly (string | undefined)[] {
    return configuration.packages.map(function (entry) {
        return entry.sourcesFolder;
    });
}

function mainPackageManifestValuesOf(
    configuration: PacktoryConfiguration
): readonly PackageConfiguration['mainPackageManifest'][] {
    return configuration.packages.map(function (entry) {
        return entry.mainPackageManifest;
    });
}

function assertParsedConfigurationMatchesInput(
    parsedConfiguration: PacktoryConfiguration,
    typedConfiguration: PacktoryConfiguration
): void {
    assert.deepStrictEqual(
        { registrySettings: parsedConfiguration.registrySettings, packageCount: parsedConfiguration.packages.length },
        { registrySettings: typedConfiguration.registrySettings, packageCount: typedConfiguration.packages.length }
    );
    assert.deepStrictEqual(namesOf(parsedConfiguration), namesOf(typedConfiguration));
    assert.deepStrictEqual(rootsOf(parsedConfiguration), rootsOf(typedConfiguration));
    assert.deepStrictEqual(sourcesFoldersOf(parsedConfiguration), sourcesFoldersOf(typedConfiguration));
    assert.deepStrictEqual(
        mainPackageManifestValuesOf(parsedConfiguration),
        mainPackageManifestValuesOf(typedConfiguration)
    );
    assert.deepStrictEqual(
        parsedConfiguration.commonPackageSettings?.sourcesFolder,
        typedConfiguration.commonPackageSettings?.sourcesFolder
    );
    assert.deepStrictEqual(
        parsedConfiguration.commonPackageSettings?.mainPackageManifest,
        typedConfiguration.commonPackageSettings?.mainPackageManifest
    );
}

function existingBundlesFor(packageConfiguration: PackageConfiguration): readonly BundleFixtureLinkedBundle[] {
    return (packageConfiguration.bundleDependencies ?? []).map(function (dependencyName) {
        return linkedBundle({ name: dependencyName, contents: [] });
    });
}

function assertResolveOptionsMatchConfiguration(
    result: ResolveAndLinkOptions,
    packageConfiguration: PackageConfiguration,
    configuration: PacktoryConfiguration
): void {
    const expectedSourcesFolder = packageConfiguration.sourcesFolder ??
        configuration.commonPackageSettings?.sourcesFolder;
    assert.strictEqual(result.sourcesFolder, expectedSourcesFolder);

    if (packageConfiguration.mainPackageManifest === undefined) {
        assert.deepStrictEqual(result.mainPackageManifest, configuration.commonPackageSettings?.mainPackageManifest);
    } else {
        assert.deepStrictEqual(result.mainPackageManifest, packageConfiguration.mainPackageManifest);
    }

    if (packageConfiguration.includeSourceMapFiles !== undefined) {
        assert.strictEqual(result.includeSourceMapFiles, packageConfiguration.includeSourceMapFiles);
    }
}

function scheduledPackage(configuration: PacktoryConfiguration, packageName: string): PackageForBuild {
    const validated = validateConfiguration(configuration);
    if (validated.isErr) {
        assert.fail(validated.error.join('\n'));
    }
    const scheduled = validated.value.packageGenerations.flat().find(function (entry) {
        return entry.name === packageName;
    });
    if (scheduled === undefined) {
        assert.fail('Expected a scheduled package');
    }
    return scheduled;
}

suite('configuration', function () {
    test('packtoryConfigurationSchema accepts generated valid config shapes unchanged', function () {
        fastCheck.assert(
            fastCheck.property(validConfigurationArbitrary, function (configuration) {
                const result = packtoryConfigurationSchema.safeParse(configuration);

                if (!result.success) {
                    assert.fail(`Validation failed with: ${result.error.message}`);
                }
                assertParsedConfigurationMatchesInput(result.data as PacktoryConfiguration, configuration);
            })
        );
    });

    test('configurationToResolveAndLinkOptions() keeps package-specific overrides over inherited common settings', function () {
        fastCheck.assert(
            fastCheck.property(validConfigurationArbitrary, function (configuration) {
                const [ packageConfiguration ] = configuration.packages;
                if (packageConfiguration === undefined) {
                    assert.fail('Expected a package configuration');
                }

                const scheduled = scheduledPackage(configuration, packageConfiguration.name);
                const result = configurationToResolveAndLinkOptions(scheduled, configuration, {
                    bundleDependencies: existingBundlesFor(packageConfiguration),
                    bundlePeerDependencies: []
                });

                assertResolveOptionsMatchConfiguration(result, packageConfiguration, configuration);
            })
        );
    });
});
