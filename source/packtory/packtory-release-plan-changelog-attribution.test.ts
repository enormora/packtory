import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    analyzedBundle,
    analyzedBundleResource,
    analyzedGeneratedManifest
} from '../test-libraries/bundle-fixtures.ts';
import {
    buildResultFor,
    previousReleaseArtifactsFor
} from '../test-libraries/release-orchestrator-fixtures.ts';
import type { AnalyzedBundleResource } from '../dead-code-eliminator/analyzed-bundle.ts';
import { createReleasePlanPackage } from './release-plan.ts';

type ArtifactFile = {
    readonly content: string;
    readonly filePath: string;
    readonly isExecutable: false;
};

type ReleasePlanFixture = {
    readonly additionalChangelogSourceFiles: readonly string[];
    readonly additionalPackageManifestAttributes?: Readonly<Record<string, unknown>> | undefined;
    readonly bundleContents: readonly AnalyzedBundleResource[];
    readonly currentArtifactFiles: readonly ArtifactFile[];
    readonly mainPackageManifest?: Readonly<Record<string, unknown>> | undefined;
    readonly packageName?: string | undefined;
    readonly previousArtifactFiles: readonly ArtifactFile[];
    readonly sharedChangelogSourceFiles?: readonly string[] | undefined;
};

function artifactFile(filePath: string, content: string): ArtifactFile {
    return { filePath, content, isExecutable: false };
}

function readmeBundleResource(targetFilePath: string): AnalyzedBundleResource {
    return analyzedBundleResource('/source/packages/package-a/README.md', { targetFilePath });
}

async function releasePlanFor(input: ReleasePlanFixture): ReturnType<typeof createReleasePlanPackage> {
    const releaseBuildResult = buildResultFor({
        previousReleaseArtifacts: previousReleaseArtifactsFor({
            version: '1.0.0',
            publishedAt: new Date('2026-05-01T00:00:00.000Z'),
            files: input.previousArtifactFiles
        }),
        ...input.packageName === undefined ? {} : { packageName: input.packageName }
    });
    return createReleasePlanPackage(
        {
            fileManager: {
                async checkReadability() {
                    return { isReadable: true };
                },
                async readFile() {
                    return '';
                }
            },
            repositoryFolder: '/'
        },
        analyzedBundle({
            name: 'package-a',
            contents: input.bundleContents
        }),
        releaseBuildResult,
        {
            changelogSourceOptions: {
                additionalPackageManifestAttributes: input.additionalPackageManifestAttributes ?? {},
                additionalChangelogSourceFiles: {
                    packageFiles: input.additionalChangelogSourceFiles,
                    sharedFiles: input.sharedChangelogSourceFiles ?? []
                },
                mainPackageManifest: input.mainPackageManifest ?? {}
            },
            currentGitHead: undefined,
            releaseArtifactFiles: input.currentArtifactFiles
        }
    );
}

suite('packtory-release-plan changelog attribution', function () {
    test('attributes changed shipped additional file content', async function () {
        const result = await releasePlanFor({
            additionalChangelogSourceFiles: [],
            bundleContents: [ readmeBundleResource('package/README.md') ],
            previousArtifactFiles: [ artifactFile('package/README.md', 'old') ],
            currentArtifactFiles: [ artifactFile('package/README.md', 'new') ]
        });

        assert.partialDeepStrictEqual(result, {
            changedArtifactFiles: [ 'README.md' ],
            changelogSourceFiles: [ 'source/packages/package-a/README.md' ]
        });
    });

    test('attributes changed shipped additional file target paths', async function () {
        const result = await releasePlanFor({
            additionalChangelogSourceFiles: [],
            bundleContents: [ readmeBundleResource('package/documentation/README.md') ],
            previousArtifactFiles: [ artifactFile('package/README.md', 'readme') ],
            currentArtifactFiles: [ artifactFile('package/documentation/README.md', 'readme') ]
        });

        assert.partialDeepStrictEqual(result, {
            changedArtifactFiles: [ 'README.md', 'documentation/README.md' ],
            changelogSourceFiles: [ 'source/packages/package-a/README.md' ]
        });
    });

    test('ignores source-only moves whose shipped target artifact is unchanged', async function () {
        const result = await releasePlanFor({
            additionalChangelogSourceFiles: [ 'source/packages/package-a/README.md' ],
            bundleContents: [
                analyzedBundleResource('/source/package-a.js', { targetFilePath: 'package/index.js' }),
                readmeBundleResource('package/README.md')
            ],
            previousArtifactFiles: [
                artifactFile('package/index.js', 'old'),
                artifactFile('package/README.md', 'readme')
            ],
            currentArtifactFiles: [
                artifactFile('package/index.js', 'new'),
                artifactFile('package/README.md', 'readme')
            ]
        });

        assert.partialDeepStrictEqual(result, {
            changedArtifactFiles: [ 'index.js' ],
            changelogSourceFiles: [ 'source/package-a.js' ]
        });
    });

    test('attributes additional package manifest sources when generated package manifests change', async function () {
        const generatedManifest = analyzedGeneratedManifest('/source/generated-package-json.js', '{}');

        const result = await releasePlanFor({
            additionalChangelogSourceFiles: [
                'source/packages/package-a/package.json',
                'source/packages/package-a/README.md'
            ],
            bundleContents: [ generatedManifest ],
            previousArtifactFiles: [ artifactFile('package/package.json', '{"type":"module"}') ],
            currentArtifactFiles: [ artifactFile('package/package.json', '{"type":"module","sideEffects":false}') ]
        });

        assert.partialDeepStrictEqual(result, {
            changedArtifactFiles: [ 'package.json' ],
            changelogSourceFiles: [ 'source/packages/package-a/package.json' ]
        });
    });

    test('attributes generated package manifest metadata fields to shared manifest inputs', async function () {
        const generatedManifest = analyzedGeneratedManifest('/source/generated-package-json.js', '{}');

        const result = await releasePlanFor({
            additionalChangelogSourceFiles: [],
            additionalPackageManifestAttributes: {
                engines: { node: '^22.0.0 || ^24.0.0 || ^26.0.0' }
            },
            bundleContents: [ generatedManifest ],
            previousArtifactFiles: [
                artifactFile(
                    'package/package.json',
                    '{"name":"package-a","version":"1.0.0","engines":{"node":"^24.0.0 || ^26.0.0"}}'
                )
            ],
            currentArtifactFiles: [
                artifactFile(
                    'package/package.json',
                    '{"name":"package-a","version":"1.0.1","engines":{"node":"^22.0.0 || ^24.0.0 || ^26.0.0"}}'
                )
            ]
        });

        assert.partialDeepStrictEqual(result, {
            changedArtifactFiles: [ 'package.json' ],
            changelogManifestFields: [ 'engines' ],
            changelogSourceFiles: [ 'package.json' ]
        });
    });

    test('names every manifest field of a package without a published manifest', async function () {
        const result = await releasePlanFor({
            additionalChangelogSourceFiles: [],
            bundleContents: [],
            previousArtifactFiles: [],
            currentArtifactFiles: [
                artifactFile('package/package.json', '{"name":"package-a","dependencies":{"react":"19.0.0"}}')
            ]
        });

        assert.deepStrictEqual(result.changelogManifestFields, [ 'dependencies.react', 'name' ]);
    });

    test('attributes shared generated package manifest metadata inputs to multiple changed packages', async function () {
        const generatedManifest = analyzedGeneratedManifest('/source/generated-package-json.js', '{}');
        const packagePlans = await Promise.all(
            [ 'pr-log', '@pr-log/core' ].map(async function (packageName) {
                return releasePlanFor({
                    additionalChangelogSourceFiles: [],
                    additionalPackageManifestAttributes: {
                        engines: { node: '^22.0.0 || ^24.0.0 || ^26.0.0' }
                    },
                    bundleContents: [ generatedManifest ],
                    currentArtifactFiles: [
                        artifactFile(
                            'package/package.json',
                            JSON.stringify({
                                name: packageName,
                                version: '1.0.1',
                                engines: { node: '^22.0.0 || ^24.0.0 || ^26.0.0' }
                            })
                        )
                    ],
                    packageName,
                    previousArtifactFiles: [
                        artifactFile(
                            'package/package.json',
                            JSON.stringify({
                                name: packageName,
                                version: '1.0.0',
                                engines: { node: '^24.0.0 || ^26.0.0' }
                            })
                        )
                    ]
                });
            })
        );

        assert.deepStrictEqual(
            packagePlans.map(function (packagePlan) {
                return {
                    name: packagePlan.name,
                    changelogSourceFiles: packagePlan.changelogSourceFiles
                };
            }),
            [
                { name: 'pr-log', changelogSourceFiles: [ 'package.json' ] },
                { name: '@pr-log/core', changelogSourceFiles: [ 'package.json' ] }
            ]
        );
    });

    test('ignores additional package manifest sources when generated package manifests are unchanged', async function () {
        const generatedManifest = analyzedGeneratedManifest('/source/generated-package-json.js', '{}');

        const result = await releasePlanFor({
            additionalChangelogSourceFiles: [ 'source/packages/package-a/package.json' ],
            bundleContents: [
                analyzedBundleResource('/source/package-a.js', { targetFilePath: 'package/index.js' }),
                generatedManifest
            ],
            previousArtifactFiles: [
                artifactFile('package/index.js', 'old'),
                artifactFile('package/package.json', '{"type":"module"}')
            ],
            currentArtifactFiles: [
                artifactFile('package/index.js', 'new'),
                artifactFile('package/package.json', '{"type":"module"}')
            ]
        });

        assert.partialDeepStrictEqual(result, {
            changedArtifactFiles: [ 'index.js' ],
            changelogSourceFiles: [ 'source/package-a.js' ]
        });
    });
});
