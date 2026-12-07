import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { Result } from 'true-myth';
import { versionedBundleWithManifest } from '../test-libraries/bundle-fixtures.ts';
import { createTestProgressBroadcaster } from '../test-libraries/result-helpers.ts';
import {
    makeResolvedPackage,
    validatePackFixtureConfiguration
} from '../test-libraries/packtory-pack-test-support.ts';
import { createInspectPackageTreeValidated } from './packtory-package-tree.ts';
import type { PackageTreeFailure, PackageTreeResult, ResolveAndLinkFailure } from './packtory-results.ts';

type TreeFixture = {
    readonly addVersion: SinonSpy;
    readonly runTree: ReturnType<typeof createInspectPackageTreeValidated>;
};

function expectError(result: PackageTreeResult): PackageTreeFailure {
    if (result.isOk) {
        assert.fail('expected Err result');
    }
    return result.error;
}

function createTreeFixture(): TreeFixture {
    const addVersion = fake.returns(versionedBundleWithManifest({
        name: 'package-a',
        manifestFile: { filePath: 'package.json', content: '{}' }
    }));
    return {
        addVersion,
        runTree: createInspectPackageTreeValidated({
            progressBroadcaster: createTestProgressBroadcaster(),
            versionManager: { addVersion }
        })
    };
}

async function inspectWith(fixture: TreeFixture, resolveAndLinkAll: SinonSpy): Promise<PackageTreeResult> {
    return fixture.runTree(validatePackFixtureConfiguration(), 'package-a', resolveAndLinkAll);
}

suite('packtory-package-tree', function () {
    test('passes resolve-and-link failures through unchanged', async function () {
        const resolveFailure: ResolveAndLinkFailure = { type: 'checks', issues: [ 'boom' ] };
        const resolveAndLinkAll = fake.resolves(Result.err(resolveFailure));
        const fixture = createTreeFixture();

        const result = await inspectWith(fixture, resolveAndLinkAll);

        assert.deepStrictEqual(expectError(result), resolveFailure);
    });

    test('returns package-not-found when no resolved package matches the requested name', async function () {
        const resolveAndLinkAll = fake.resolves(Result.ok([ makeResolvedPackage({ name: 'other' }) ]));
        const fixture = createTreeFixture();

        const result = await inspectWith(fixture, resolveAndLinkAll);

        assert.deepStrictEqual(expectError(result), { type: 'package-not-found', packageName: 'package-a' });
    });

    test('stamps and collects the selected package without vendoring bundle dependencies', async function () {
        const bundleDependency = { name: 'dep' };
        const resolveAndLinkAll = fake.resolves(Result.ok([
            makeResolvedPackage({ bundleDependencies: [ bundleDependency ] })
        ]));
        const fixture = createTreeFixture();

        const result = await inspectWith(fixture, resolveAndLinkAll);

        assert.strictEqual(result.isOk, true);
        assert.deepStrictEqual(fixture.addVersion.firstCall.args[0], {
            bundle: makeResolvedPackage().analyzedBundle,
            version: '0.0.0',
            mainPackageManifest: { type: 'module' },
            bundleDependencies: [ { name: 'dep', version: '0.0.0' } ],
            bundlePeerDependencies: [],
            additionalPackageManifestAttributes: {},
            allowMutableSpecifiers: [],
            substitutionPublicModuleSourcePaths: undefined
        });
    });

    test('returns entries without report subscribers', async function () {
        const entries = [
            { path: 'package.json', sizeBytes: 2, kind: 'manifest', status: 'generated', badges: [] }
        ] as const;
        const resolveAndLinkAll = fake.resolves(Result.ok([ makeResolvedPackage() ]));
        const fixture = createTreeFixture();

        const result = await inspectWith(fixture, resolveAndLinkAll);

        assert.deepStrictEqual(result.isOk ? result.value : undefined, { packageName: 'package-a', entries });
    });
});
