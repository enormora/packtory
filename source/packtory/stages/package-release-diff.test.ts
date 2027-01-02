import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import type { FileDescription } from '../../file-manager/file-description.ts';
import type { FileSetDiff } from '../../report/release-diff/file-set-diff.ts';
import { publishedReleaseArtifactsFixture } from '../../test-libraries/published-release-artifact-fixtures.ts';
import {
    buildAndPublishResultFixture,
    prepareReleasePackageFixture,
    versionedPublishBundleFixture
} from '../../test-libraries/publish-stage-fixtures.ts';
import { buildSoftwareBillOfMaterialsFixtureContent } from '../../test-libraries/software-bill-of-materials-fixtures.ts';
import { comparePreparedRelease } from './package-release-diff.ts';
import type { PreparedReleasePackage } from './publish-stage.ts';

function prepareAlreadyPublishedPackage(): PreparedReleasePackage {
    const bundle = versionedPublishBundleFixture('package-a', '1.0.0');
    return prepareReleasePackageFixture({
        ...buildAndPublishResultFixture(bundle),
        status: 'already-published',
        previousReleaseArtifacts: publishedReleaseArtifactsFixture({ version: '1.0.0', gitHead: undefined, files: [] })
    });
}

function compareSoftwareBillOfMaterials(previous: string, current: string): FileSetDiff {
    const filePath = 'software-bill-of-materials.cyclonedx.json';
    const bundle = versionedPublishBundleFixture('package-a', '1.0.0');
    const prepared = prepareReleasePackageFixture({
        ...buildAndPublishResultFixture(bundle),
        previousReleaseArtifacts: publishedReleaseArtifactsFixture({
            version: '1.0.0',
            gitHead: undefined,
            files: [ { filePath, content: previous, isExecutable: false } ]
        })
    });

    const result = comparePreparedRelease({
        collectContents() {
            return [ { filePath, content: current, isExecutable: false } ];
        }
    }, prepared);
    return result.files;
}

suite('comparePreparedRelease()', function () {
    test('returns empty file buckets for an already-published package', function () {
        const prepared = prepareAlreadyPublishedPackage();

        const result = comparePreparedRelease({ collectContents: fake.returns([]) }, prepared);

        assert.partialDeepStrictEqual(result, { state: 'unchanged', previousVersionLabel: '1.0.0' });
        assert.deepStrictEqual(result.files, { added: [], removed: [], modified: [], unchanged: [] });
    });

    test('marks all bundled files as added on first publish', function () {
        const bundle = versionedPublishBundleFixture('package-a', '1.0.0');
        const prepared = prepareReleasePackageFixture(buildAndPublishResultFixture(bundle));
        const newFiles: readonly FileDescription[] = [
            { filePath: 'package.json', content: '{}', isExecutable: false },
            { filePath: 'bin/cli.js', content: '#!/usr/bin/env node\n', isExecutable: true }
        ];

        const result = comparePreparedRelease({ collectContents: fake.returns(newFiles) }, prepared);

        assert.partialDeepStrictEqual(result, { state: 'first-publish', versionTransition: '(unpublished) -> 1.0.0' });
        assert.deepStrictEqual(result.files, {
            added: [
                { path: 'package.json', sizeBytes: 2, isExecutable: false },
                { path: 'bin/cli.js', sizeBytes: 20, isExecutable: true }
            ],
            removed: [],
            modified: [],
            unchanged: []
        });
    });

    test('measures added-file sizes in UTF-8 bytes', function () {
        const bundle = versionedPublishBundleFixture('package-a', '1.0.0');
        const prepared = prepareReleasePackageFixture(buildAndPublishResultFixture(bundle));
        const newFiles: readonly FileDescription[] = [
            { filePath: 'r.md', content: 'á', isExecutable: false }
        ];

        const result = comparePreparedRelease({ collectContents: fake.returns(newFiles) }, prepared);

        assert.strictEqual(result.files.added[0]?.sizeBytes, Buffer.byteLength('á', 'utf8'));
    });

    test('passes the bundle, package target, and extra files to the artifacts builder', function () {
        const collectContents = fake.returns([]);
        const extraFile: FileDescription = {
            filePath: 'software-bill-of-materials.cyclonedx.json',
            content: '{}',
            isExecutable: false
        };
        const bundle = versionedPublishBundleFixture('package-a', '1.0.0');
        const prepared = prepareReleasePackageFixture({
            ...buildAndPublishResultFixture(bundle),
            extraFiles: [ extraFile ]
        });

        comparePreparedRelease({ collectContents }, prepared);

        assert.deepStrictEqual(
            { callCount: collectContents.callCount, args: collectContents.firstCall.args },
            { callCount: 1, args: [ bundle, 'package', [ extraFile ] ] }
        );
    });

    test('skips artifact collection for an already-published package', function () {
        const collectContents = fake.returns([]);
        const prepared = prepareAlreadyPublishedPackage();

        comparePreparedRelease({ collectContents }, prepared);

        assert.strictEqual(collectContents.callCount, 0);
    });

    test('compares files when there is a previous release', function () {
        const newFiles: readonly FileDescription[] = [
            { filePath: 'package.json', content: '{"version":"1.0.1"}\n', isExecutable: false },
            { filePath: 'lib/index.js', content: 'export const x = 2;\n', isExecutable: false }
        ];
        const previousFiles: readonly FileDescription[] = [
            { filePath: 'package.json', content: '{"version":"1.0.0"}\n', isExecutable: false },
            { filePath: 'lib/index.js', content: 'export const x = 1;\n', isExecutable: false },
            { filePath: 'lib/legacy.js', content: '// gone\n', isExecutable: false }
        ];
        const bundle = versionedPublishBundleFixture('package-a', '1.0.1');
        const prepared = prepareReleasePackageFixture({
            ...buildAndPublishResultFixture(bundle),
            previousReleaseArtifacts: publishedReleaseArtifactsFixture({
                version: '1.0.0',
                gitHead: undefined,
                files: previousFiles
            })
        });

        const result = comparePreparedRelease({ collectContents: fake.returns(newFiles) }, prepared);

        assert.partialDeepStrictEqual(result, { state: 'changed', versionTransition: '1.0.0 -> 1.0.1' });
        assert.deepStrictEqual(
            {
                modified: result.files.modified.length,
                removed: result.files.removed.length,
                added: result.files.added.length,
                unchanged: result.files.unchanged.length
            },
            { modified: 2, removed: 1, added: 0, unchanged: 0 }
        );
    });

    test('classifies an SBOM that differs only in the packtory tool version as unchanged', function () {
        const previous = buildSoftwareBillOfMaterialsFixtureContent({ packtoryVersion: '1.2.3' });
        const current = buildSoftwareBillOfMaterialsFixtureContent({ packtoryVersion: '9.9.9' });

        const files = compareSoftwareBillOfMaterials(previous, current);

        assert.deepStrictEqual(
            { modified: files.modified.length, unchanged: files.unchanged.length },
            { modified: 0, unchanged: 1 }
        );
        assert.strictEqual(files.unchanged[0]?.path, 'software-bill-of-materials.cyclonedx.json');
    });

    test('flags an SBOM as modified when its dependency data changes', function () {
        const previous = buildSoftwareBillOfMaterialsFixtureContent({
            packtoryVersion: '1.2.3',
            dependencyComponents: [ { name: 'old-dependency', version: '1.0.0' } ]
        });
        const current = buildSoftwareBillOfMaterialsFixtureContent({
            packtoryVersion: '9.9.9',
            dependencyComponents: [ { name: 'new-dependency', version: '2.0.0' } ]
        });

        const files = compareSoftwareBillOfMaterials(previous, current);

        assert.strictEqual(files.modified.length, 1);
        assert.strictEqual(files.modified[0]?.path, 'software-bill-of-materials.cyclonedx.json');
    });
});
