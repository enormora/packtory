import assert from 'node:assert';
import { suite, test } from 'mocha';
import { makeResolvedPackage, packBundle } from '../test-libraries/packtory-pack-test-support.ts';
import { collectBundleDependencies, type BundleDependencyClosure } from './pack-bundle-dependencies.ts';
import { resolvedPackagesByName } from './resolved-package.ts';

function closureWithSharedDependency(): BundleDependencyClosure {
    const target = makeResolvedPackage({ bundleDependencyNames: [ 'shared' ] });
    const packages = [ target, makeResolvedPackage({ name: 'shared' }) ];
    return collectBundleDependencies(target, {
        packages,
        packagesByName: resolvedPackagesByName(packages),
        versionPackage({ resolveOptions: { name } }) {
            return { ...packBundle({ name, version: '0.0.0' }), peerDependencies: { react: '^19.0.0' } };
        }
    });
}

suite('pack bundle dependencies', function () {
    test('names every bundled dependency', function () {
        assert.deepStrictEqual(closureWithSharedDependency().packageNames, new Set([ 'shared' ]));
    });

    test('collects the peer dependencies of every bundled dependency', function () {
        assert.deepStrictEqual(
            closureWithSharedDependency().peerRequirements,
            new Map([ [ 'shared', [ 'react' ] ] ])
        );
    });
});
