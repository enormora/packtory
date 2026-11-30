import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { PackageForBuild } from '../../configuration/configuration.ts';
import { preparePackageOptions } from './prepare-package-options.ts';

function configuredPackage(): PackageForBuild {
    return {
        name: 'package-a',
        roots: { main: { javaScript: 'index.js' } },
        sourcesFolder: '/source',
        mainPackageManifest: { type: 'module' },
        publishSettings: { access: 'public' },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' },
        bundleDependencies: [],
        bundlePeerDependencies: [],
        bundleDependencyClosureNames: []
    };
}

suite('prepare-package-options', function () {
    test('preparePackageOptions defaults versioning to automatic when not configured', function () {
        const prepared = preparePackageOptions(
            configuredPackage(),
            { packages: [] },
            { bundleDependencies: [], bundlePeerDependencies: [] }
        );

        assert.deepStrictEqual(prepared.versioning, { automatic: true });
    });

    test('preparePackageOptions normalizes root paths against the sources folder', function () {
        const prepared = preparePackageOptions(
            configuredPackage(),
            { packages: [] },
            { bundleDependencies: [], bundlePeerDependencies: [] }
        );

        assert.strictEqual(prepared.sharedOptions.roots.main?.javaScript, '/source/index.js');
    });
});
