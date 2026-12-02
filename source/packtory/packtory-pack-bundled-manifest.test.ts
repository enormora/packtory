import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { Result } from 'true-myth';
import { analyzedBundleResource, analyzedGeneratedManifest } from '../test-libraries/bundle-fixtures.ts';
import {
    buildDependenciesWith,
    makeResolvedPackage,
    runVendorAndExpectExtraFiles,
    sortedFilePaths,
    packBundle
} from '../test-libraries/packtory-pack-test-support.ts';
import { createRunPackValidated } from './packtory-pack.ts';

type VersionInput = {
    readonly bundle: {
        readonly name: string;
    };
};

suite('packtory-pack bundled dependency manifests', function () {
    test('does not duplicate a bundled dependency generated package.json when contents include it', async function () {
        const versionedTarget = packBundle({ name: 'package-a', version: '0.0.0' });
        const versionedDependency = packBundle({ name: 'dep', version: '0.0.0' }, [
            analyzedGeneratedManifest('/package.json', '{"name":"dep"}'),
            analyzedBundleResource('/index.js', { content: 'export {};' })
        ]);
        const addVersion = fake(function (options: VersionInput) {
            return options.bundle.name === 'dep' ? versionedDependency : versionedTarget;
        });
        const packEmitterPack = fake.resolves(undefined);
        const resolveAndLinkAll = fake.resolves(Result.ok([
            makeResolvedPackage({ bundleDependencyNames: [ 'dep' ] }),
            makeResolvedPackage({ name: 'dep' })
        ]));
        const runPack = createRunPackValidated(buildDependenciesWith(addVersion, packEmitterPack));

        const extraFiles = await runVendorAndExpectExtraFiles(
            runPack,
            resolveAndLinkAll,
            packEmitterPack
        );

        assert.deepStrictEqual(sortedFilePaths(extraFiles), [
            'node_modules/dep/index.js',
            'node_modules/dep/package.json'
        ]);
    });
});
