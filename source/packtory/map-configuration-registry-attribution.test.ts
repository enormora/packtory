import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PacktoryConfiguration } from '../configuration/configuration.ts';
import {
    fooPackageConfigurationFactory,
    validConfigurationFixture
} from '../test-libraries/configuration-fixtures.ts';
import { createBuildOptionsForPackage, type BuildAndPublishOptions } from './map-configuration.ts';

function buildOptions(settings: Partial<PacktoryConfiguration>): BuildAndPublishOptions {
    const configuration = validConfigurationFixture({
        packages: [ fooPackageConfigurationFactory.build({ sourcesFolder: 'packages/foo' }) ],
        registrySettings: undefined,
        ...settings
    });
    const [ packageConfiguration ] = configuration.packageGenerations.flat();
    if (packageConfiguration === undefined) {
        assert.fail('Expected a configured package');
    }
    const createOptions = createBuildOptionsForPackage(configuration, '/repo', undefined);
    return createOptions(packageConfiguration, {
        bundleDependencies: [],
        bundlePeerDependencies: [],
        bundleDependencyClosure: []
    });
}

suite('map-config registry and attribution', function () {
    test('preserves the configured registrySettings on the produced options', function () {
        const registrySettings = {
            registryAddress: 'https://registry.example',
            authentication: { type: 'bearer-token', token: 'tok' }
        } as const;
        assert.deepStrictEqual(buildOptions({ registrySettings }).registrySettings, registrySettings);
    });

    test('defaults registrySettings to an empty object when the config omits them', function () {
        assert.deepStrictEqual(buildOptions({}).registrySettings, {});
    });

    test('resolves attribution paths before building package options', function () {
        const result = buildOptions({
            changelog: {
                outputs: [
                    { kind: 'repository-file', path: 'CHANGELOG.md' },
                    { kind: 'package-file', path: 'CHANGELOG.md' }
                ]
            }
        });

        assert.deepStrictEqual(result.ignoredAttributionPaths, [ 'CHANGELOG.md', 'packages/foo/CHANGELOG.md' ]);
    });
});
