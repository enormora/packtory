/* eslint-disable import/max-dependencies -- release diff tests cover scheduler, artifacts, SBOM, and result fixtures together */
import assert from 'node:assert';
import { suite, test } from 'mocha';
import { hasAtLeast } from 'remeda';
import { fake, type SinonSpy } from 'sinon';
import { Maybe, Result } from 'true-myth';
import {
    publicationStateFixture,
    publishedReleaseArtifactsFixture,
    type PublicationFixtureOverrides
} from '../../test-libraries/published-release-artifact-fixtures.ts';
import { noPublication } from '../../bundle-emitter/publication-outcome.ts';
import { assertDeepSubset } from '../../test-libraries/deep-subset-assertion.ts';
import { packageConfigurationFixture, validConfigurationFixture } from '../../test-libraries/configuration-fixtures.ts';
import type { FileDescription } from '../../file-manager/file-description.ts';
import type { ValidConfigurationResult } from '../../configuration/validation.ts';
import { createIteratingScheduler } from '../../test-libraries/iterating-scheduler.ts';
import { buildSoftwareBillOfMaterialsFixtureContent } from '../../test-libraries/software-bill-of-materials-fixtures.ts';
import { versionedBundleWithManifest } from '../../test-libraries/bundle-fixtures.ts';
import type { PreparedBuildResult } from '../package-publication.ts';
import type { Scheduler as PackageScheduler } from '../scheduler.ts';
import type { FileSetDiff, PackageReleaseDiff } from '../../report/release-diff/file-set-diff.ts';
import { resolvedPublishScheduleFixture } from '../../test-libraries/publish-stage-fixtures.ts';
import { completedPackageAnalysis } from './package-analysis-stage.ts';
import {
    runReleaseDiffStage as runPreparedReleaseDiff,
    type ReleaseDiffStageDependencies,
    type ReleaseDiffStageResult
} from './release-diff-stage.ts';

async function runReleaseDiffStage(
    dependencies: ReleaseDiffStageDependencies,
    configuration: ValidConfigurationResult,
    results: readonly PreparedBuildResult[]
): Promise<ReleaseDiffStageResult> {
    const byName = new Map(results.map(function (result) {
        return [ result.bundle.name, result ] as const;
    }));
    const resolved = await resolvedPublishScheduleFixture(configuration);
    const generations = completedPackageAnalysis(resolved).generations.flatMap(
        function (generation) {
            const prepared = generation.flatMap(function (resolvedPackage) {
                const result = byName.get(resolvedPackage.resolveOptions.name);
                return result === undefined ? [] : { result, resolvedPackage };
            });
            return hasAtLeast(prepared, 1) ? [ prepared ] : [];
        }
    );
    assert.strictEqual(generations.flat().length, results.length);
    assert.ok(hasAtLeast(generations, 1));
    return runPreparedReleaseDiff(dependencies, generations);
}

type ArtifactsBuilderStub = {
    readonly collectContents: SinonSpy;
};

function configurationFor(packageNames: readonly string[]): ValidConfigurationResult {
    return validConfigurationFixture({
        packages: packageNames.map(function (name) {
            return packageConfigurationFixture({ name });
        })
    });
}

type PreparedReleaseFields = Partial<Pick<PreparedBuildResult, 'bundle' | 'extraFiles' | 'publication'>>;
type PreparedReleaseOverrides = PreparedReleaseFields & PublicationFixtureOverrides;

function packageAResult(overrides: PreparedReleaseOverrides = {}): PreparedBuildResult {
    const name = 'package-a';
    return {
        ...publicationStateFixture(overrides),
        publication: noPublication,
        bundle: overrides.bundle ?? versionedBundleWithManifest({
            name,
            version: '1.0.0',
            manifestFile: { filePath: 'package.json', content: `{"name":"${name}","version":"1.0.0"}\n` }
        }),
        extraFiles: overrides.extraFiles ?? []
    };
}

function artifactsBuilderReturning(files: readonly FileDescription[]): ArtifactsBuilderStub {
    return { collectContents: fake.returns(files) };
}

async function runPackageAStage(
    files: readonly FileDescription[]
): ReturnType<typeof runReleaseDiffStage> {
    return runReleaseDiffStage(
        {
            artifactsBuilder: artifactsBuilderReturning(files),
            scheduler: createIteratingScheduler([ 'package-a' ])
        },
        configurationFor([ 'package-a' ]),
        [ packageAResult({}) ]
    );
}

function expectOk(result: ReleaseDiffStageResult): readonly PackageReleaseDiff[] {
    if (result.isErr) {
        assert.fail('expected ok result');
    }
    return result.value;
}

function expectFirstEntry(result: ReleaseDiffStageResult): PackageReleaseDiff {
    const [ first ] = expectOk(result);
    if (first === undefined) {
        assert.fail('expected first result');
    }
    return first;
}

async function runSoftwareBillOfMaterialsDiff(
    previousSoftwareBillOfMaterials: string,
    currentSoftwareBillOfMaterials: string
): Promise<FileSetDiff> {
    const newFiles: readonly FileDescription[] = [
        {
            filePath: 'software-bill-of-materials.cyclonedx.json',
            content: currentSoftwareBillOfMaterials,
            isExecutable: false
        }
    ];
    const previousFiles: readonly FileDescription[] = [
        {
            filePath: 'software-bill-of-materials.cyclonedx.json',
            content: previousSoftwareBillOfMaterials,
            isExecutable: false
        }
    ];
    const result = await runReleaseDiffStage(
        {
            artifactsBuilder: artifactsBuilderReturning(newFiles),
            scheduler: createIteratingScheduler([ 'package-a' ])
        },
        configurationFor([ 'package-a' ]),
        [
            packageAResult({
                previousReleaseArtifacts: Maybe.just({ version: '1.0.0', gitHead: undefined, files: previousFiles })
            })
        ]
    );
    if (result.isErr) {
        assert.fail('expected ok result');
    }
    const entry = expectFirstEntry(result);
    return entry.files;
}

async function runAlreadyPublishedPackageAStage(
    artifactsBuilder: ArtifactsBuilderStub
): ReturnType<typeof runReleaseDiffStage> {
    return runReleaseDiffStage(
        {
            artifactsBuilder,
            scheduler: createIteratingScheduler([ 'package-a' ])
        },
        configurationFor([ 'package-a' ]),
        [
            packageAResult({
                status: 'already-published',
                previousReleaseArtifacts: publishedReleaseArtifactsFixture({
                    version: '1.0.0',
                    gitHead: undefined,
                    files: []
                })
            })
        ]
    );
}

function registerBasicDiffTests(): void {
    test('projects the successful packages after partial preparation', async function () {
        const result = await runReleaseDiffStage(
            {
                artifactsBuilder: artifactsBuilderReturning([]),
                scheduler: createIteratingScheduler([ 'package-a' ])
            },
            configurationFor([ 'package-a', 'package-broken' ]),
            [ packageAResult() ]
        );

        const names = expectOk(result).map(function (entry) {
            return entry.name;
        });
        assert.deepStrictEqual(names, [ 'package-a' ]);
    });

    test('produces an unchanged entry with all four file buckets empty when the BuildAndPublishResult is already-published', async function () {
        const result = await runAlreadyPublishedPackageAStage(artifactsBuilderReturning([]));

        const first = expectFirstEntry(result);
        assert.partialDeepStrictEqual(first, {
            state: 'unchanged',
            previousVersionLabel: '1.0.0'
        });
        assert.deepStrictEqual(first.files, { added: [], removed: [], modified: [], unchanged: [] });
    });

    test('produces a first-publish state with all bundled files in `added`, empty `removed`/`modified`/`unchanged`', async function () {
        const result = await runPackageAStage([
            { filePath: 'package.json', content: '{}', isExecutable: false },
            { filePath: 'bin/cli.js', content: '#!/usr/bin/env node\n', isExecutable: true }
        ]);

        const first = expectFirstEntry(result);
        assert.partialDeepStrictEqual(first, {
            state: 'first-publish',
            versionTransition: '(unpublished) -> 1.0.0'
        });
        assert.deepStrictEqual(first.files, {
            added: [
                { path: 'package.json', sizeBytes: 2, isExecutable: false },
                { path: 'bin/cli.js', sizeBytes: 20, isExecutable: true }
            ],
            removed: [],
            modified: [],
            unchanged: []
        });
    });

    test('measures added-file sizes in UTF-8 bytes', async function () {
        const result = await runPackageAStage([ { filePath: 'r.md', content: 'á', isExecutable: false } ]);

        const first = expectFirstEntry(result);
        const [ added ] = first.files.added;
        if (added === undefined) {
            assert.fail('expected added file');
        }
        assert.strictEqual(added.sizeBytes, Buffer.byteLength('á', 'utf8'));
    });

    test('passes the bundle, the "package" target tag, and the extraFiles to artifactsBuilder.collectContents', async function () {
        const collectContents = fake.returns([]);
        const extraFile: FileDescription = {
            filePath: 'software-bill-of-materials.cyclonedx.json',
            content: '{}',
            isExecutable: false
        };
        const bundle = versionedBundleWithManifest({
            name: 'package-a',
            version: '1.0.0'
        });

        await runReleaseDiffStage(
            {
                artifactsBuilder: { collectContents },
                scheduler: createIteratingScheduler([ 'package-a' ])
            },
            configurationFor([ 'package-a' ]),
            [
                {
                    status: 'new-version',
                    publication: noPublication,
                    bundle,
                    extraFiles: [ extraFile ],
                    previousReleaseArtifacts: Maybe.nothing()
                }
            ]
        );

        assert.deepStrictEqual(
            { callCount: collectContents.callCount, args: collectContents.firstCall.args },
            { callCount: 1, args: [ bundle, 'package', [ extraFile ] ] }
        );
    });

    test('does not call artifactsBuilder.collectContents for an already-published package', async function () {
        const collectContents = fake.returns([]);
        await runAlreadyPublishedPackageAStage({ collectContents });
        assert.strictEqual(collectContents.callCount, 0);
    });
}

function registerSchedulerTests(): void {
    test('forwards a scheduler partial failure as a release-diff partial failure with diff successes', async function () {
        const failingError = new Error('something exploded');
        const failingScheduler: Pick<PackageScheduler, 'runIndependentSchedule'> = {
            async runIndependentSchedule() {
                return Result.err({
                    skipped: [ { packageName: 'later', reason: 'An earlier dependency generation failed' } ],
                    succeededGenerations: [],
                    failures: [ failingError ]
                });
            }
        };

        const result = await runReleaseDiffStage(
            {
                artifactsBuilder: artifactsBuilderReturning([]),
                scheduler: failingScheduler
            },
            configurationFor([ 'package-a' ]),
            [ packageAResult() ]
        );

        if (result.isOk) {
            assert.fail('expected Err');
        }
        assertDeepSubset(result, {
            error: {
                skipped: [ { packageName: 'later', reason: 'An earlier dependency generation failed' } ],
                failures: [ failingError ],
                succeeded: []
            }
        });
    });
}

function registerChangedDiffTests(): void {
    test('produces a changed state with a file-set diff when there is a previous release', async function () {
        const newFiles: readonly FileDescription[] = [
            { filePath: 'package.json', content: '{"version":"1.0.1"}\n', isExecutable: false },
            { filePath: 'lib/index.js', content: 'export const x = 2;\n', isExecutable: false }
        ];
        const previousFiles: readonly FileDescription[] = [
            { filePath: 'package.json', content: '{"version":"1.0.0"}\n', isExecutable: false },
            { filePath: 'lib/index.js', content: 'export const x = 1;\n', isExecutable: false },
            { filePath: 'lib/legacy.js', content: '// gone\n', isExecutable: false }
        ];

        const result = await runReleaseDiffStage(
            {
                artifactsBuilder: artifactsBuilderReturning(newFiles),
                scheduler: createIteratingScheduler([ 'package-a' ])
            },
            configurationFor([ 'package-a' ]),
            [
                packageAResult({
                    bundle: {
                        ...versionedBundleWithManifest({ name: 'package-a', version: '1.0.1' }),
                        manifestFile: {
                            filePath: 'package.json',
                            content: '{"name":"package-a","version":"1.0.1"}\n',
                            isExecutable: false
                        }
                    },
                    previousReleaseArtifacts: Maybe.just({ version: '1.0.0', gitHead: undefined, files: previousFiles })
                })
            ]
        );

        const entry = expectFirstEntry(result);
        assertDeepSubset(entry, {
            state: 'changed',
            versionTransition: '1.0.0 -> 1.0.1'
        });
        assert.deepStrictEqual(
            {
                modified: entry.files.modified.length,
                removed: entry.files.removed.length,
                added: entry.files.added.length,
                unchanged: entry.files.unchanged.length
            },
            { modified: 2, removed: 1, added: 0, unchanged: 0 }
        );
    });

    test('classifies an SBOM that differs only in the packtory tool version as unchanged', async function () {
        const previousSoftwareBillOfMaterials = buildSoftwareBillOfMaterialsFixtureContent({
            packtoryVersion: '1.2.3'
        });
        const currentSoftwareBillOfMaterials = buildSoftwareBillOfMaterialsFixtureContent({ packtoryVersion: '9.9.9' });
        const files = await runSoftwareBillOfMaterialsDiff(
            previousSoftwareBillOfMaterials,
            currentSoftwareBillOfMaterials
        );
        assert.deepStrictEqual(
            { modified: files.modified.length, unchanged: files.unchanged.length },
            { modified: 0, unchanged: 1 }
        );
        assert.strictEqual(files.unchanged[0]?.path, 'software-bill-of-materials.cyclonedx.json');
    });

    test('still flags an SBOM as modified when it has changes beyond the packtory tool version', async function () {
        const previousSoftwareBillOfMaterials = buildSoftwareBillOfMaterialsFixtureContent({
            packtoryVersion: '1.2.3',
            dependencyComponents: [ { name: 'old-dependency', version: '1.0.0' } ]
        });
        const currentSoftwareBillOfMaterials = buildSoftwareBillOfMaterialsFixtureContent({
            packtoryVersion: '9.9.9',
            dependencyComponents: [ { name: 'new-dependency', version: '2.0.0' } ]
        });
        const files = await runSoftwareBillOfMaterialsDiff(
            previousSoftwareBillOfMaterials,
            currentSoftwareBillOfMaterials
        );
        assert.strictEqual(files.modified.length, 1);
        assert.strictEqual(files.modified[0]?.path, 'software-bill-of-materials.cyclonedx.json');
    });
}

suite('release-diff-stage', function () {
    registerBasicDiffTests();
    registerSchedulerTests();
    registerChangedDiffTests();
});
