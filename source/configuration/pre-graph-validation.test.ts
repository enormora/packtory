import assert from 'node:assert';
import { suite, test } from 'mocha';
import { packageConfigurationFixture, publicPublishSettings } from '../test-libraries/configuration-fixtures.ts';
import {
    packageListToRecord,
    type PackageConfiguration,
    type PackageSourceConfiguration
} from './configuration.ts';
import { preparePackagesForGraph } from './pre-graph-validation.ts';

const packageConfiguration: (overrides: Partial<PackageConfiguration>) => PackageConfiguration =
    packageConfigurationFixture;

function withSourceSettings(
    configuredPackage: PackageConfiguration
): readonly [PackageSourceConfiguration] {
    return [ {
        packageConfiguration: configuredPackage,
        sourcesFolder: 'source',
        mainPackageManifest: { type: 'module' }
    } ];
}

suite('pre-graph-validation', function () {
    test('packageListToRecord indexes packages by name', function () {
        const packageA = packageConfiguration({ name: 'a' });
        const packageB = packageConfiguration({ name: 'b' });

        assert.deepStrictEqual(packageListToRecord([ packageA, packageB ]), { a: packageA, b: packageB });
    });

    test('preparePackagesForGraph returns no issues for a well-formed single-package config with publishSettings on the package', function () {
        const configuration = packageConfiguration({ publishSettings: publicPublishSettings });

        assert.ok(preparePackagesForGraph({}, withSourceSettings(configuration)).prepared.isOk);
    });

    test('preparePackagesForGraph reports a missing publishSettings placement', function () {
        const configuration = packageConfiguration({});

        const result = preparePackagesForGraph({}, withSourceSettings(configuration)).prepared;
        assert.ok(result.isErr);
        assert.ok(
            result.error.includes(
                'publishSettings must be set in commonPackageSettings or in every package'
            )
        );
    });

    test('preparePackagesForGraph reports a missing bundle dependency target', function () {
        const configuration = packageConfiguration({
            publishSettings: publicPublishSettings,
            bundleDependencies: [ 'missing' ]
        });

        const result = preparePackagesForGraph({}, withSourceSettings(configuration)).prepared;
        assert.ok(result.isErr);
        assert.ok(
            result.error.includes(
                'Bundle dependency "missing" referenced in "package-a" does not exist'
            )
        );
    });

    test('preparePackagesForGraph reports a root configuration violation', function () {
        const configuration = packageConfiguration({
            publishSettings: publicPublishSettings,
            roots: { main: { javaScript: 'index.js' }, extra: { javaScript: 'extra.js' } }
        });

        const result = preparePackagesForGraph({}, withSourceSettings(configuration)).prepared;
        assert.ok(result.isErr);
        assert.ok(
            result.error.includes(
                'Package "package-a" must define defaultModuleRoot when multiple roots exist'
            )
        );
    });
});
