import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    pullRequestChangedFileFactory,
    type PullRequestChangedFileShape
} from '../test-libraries/pull-request-log-fixtures.ts';
import { expandChangelogSourceFilesForHistory } from './changelog-source-file-history.ts';
import type { ChangedReleaseClassification, ReleasePlanPackage } from './packtory-results.ts';

function packagePlan(
    changelogSourceFiles: readonly string[],
    releaseClassification: ChangedReleaseClassification = 'substantive'
): ReleasePlanPackage {
    return {
        name: 'package-a',
        previousVersion: '1.0.0',
        nextVersion: '1.0.1',
        artifactState: 'changed',
        releaseClassification,
        changed: true,
        previousGitHead: undefined,
        currentGitHead: 'head',
        latestRegistryMetadata: { version: '1.0.0', publishedAt: undefined, gitHead: undefined },
        artifactFiles: [],
        changedArtifactFiles: [],
        sourceFiles: [],
        changelogManifestFields: [],
        changelogDependencyNames: [],
        changelogDependencyUpdates: [],
        changelogSourceFiles
    };
}

function changedFile(path: string, status: PullRequestChangedFileShape['status']): PullRequestChangedFileShape {
    return pullRequestChangedFileFactory.build({ path, status });
}

function changedFilesByPullRequest(
    entries: readonly (readonly [number, PullRequestChangedFileShape])[]
): ReadonlyMap<number, readonly PullRequestChangedFileShape[]> {
    const filesByPullRequest = new Map<number, PullRequestChangedFileShape[]>();
    for (const [ pullRequestNumber, file ] of entries) {
        filesByPullRequest.set(pullRequestNumber, [ ...filesByPullRequest.get(pullRequestNumber) ?? [], file ]);
    }
    return filesByPullRequest;
}

function expand(
    plan: ReleasePlanPackage,
    filesByPullRequest: ReadonlyMap<number, readonly PullRequestChangedFileShape[]>,
    sourceFileRoots: readonly string[] = [ 'source/rules' ]
): readonly string[] {
    return expandChangelogSourceFilesForHistory({
        packagePlan: plan,
        changedFilesByPullRequest: filesByPullRequest,
        sourceFileRoots
    });
}

function registerRenameTests(): void {
    test('follows rename chains from the current source file to earlier source names', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ]),
            changedFilesByPullRequest([
                [
                    2,
                    pullRequestChangedFileFactory.build({
                        path: 'source/rules/current-rule.ts',
                        previousPath: 'source/rules/middle-rule.ts',
                        status: 'renamed'
                    })
                ],
                [
                    1,
                    pullRequestChangedFileFactory.build({
                        path: 'source/rules/middle-rule.ts',
                        previousPath: 'source/rules/old-rule.ts',
                        status: 'renamed'
                    })
                ]
            ])
        );

        assert.deepStrictEqual(result, [
            'source/rules/current-rule.ts',
            'source/rules/middle-rule.ts',
            'source/rules/old-rule.ts'
        ]);
    });

    test('follows rename chains from a selected previous source file to its newer name', function () {
        const result = expand(
            packagePlan([ 'source/rules/old-rule.ts' ]),
            changedFilesByPullRequest([
                [
                    1,
                    pullRequestChangedFileFactory.build({
                        path: 'source/rules/current-rule.ts',
                        previousPath: 'source/rules/old-rule.ts',
                        status: 'renamed'
                    })
                ]
            ])
        );

        assert.deepStrictEqual(result, [ 'source/rules/old-rule.ts', 'source/rules/current-rule.ts' ]);
    });

    test('does not add unrelated renamed files', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ]),
            changedFilesByPullRequest([
                [
                    1,
                    pullRequestChangedFileFactory.build({
                        path: 'source/rules/unrelated-rule.ts',
                        previousPath: 'source/rules/unrelated-old-rule.ts',
                        status: 'renamed'
                    })
                ]
            ])
        );

        assert.deepStrictEqual(result, [ 'source/rules/current-rule.ts' ]);
    });
}

function registerTargetAttachedDeleteTests(): void {
    test('adds deleted package source files from pull requests that also touch selected source files', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ], 'dependency-only'),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/other/unrelated.ts', 'modified')
                ],
                [
                    1,
                    changedFile('source/rules/current-rule.ts', 'modified')
                ],
                [
                    1,
                    changedFile('source/rules/subsumed-rule.ts', 'deleted')
                ]
            ])
        );

        assert.deepStrictEqual(result, [ 'source/rules/current-rule.ts', 'source/rules/subsumed-rule.ts' ]);
    });

    test('adds deleted repository source files from derived changelog source roots', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/current-rule.ts', 'modified')
                ],
                [
                    1,
                    changedFile('source/rules/subsumed-rule.ts', 'deleted')
                ]
            ]),
            [ 'target/build/source' ]
        );

        assert.deepStrictEqual(result, [ 'source/rules/current-rule.ts', 'source/rules/subsumed-rule.ts' ]);
    });

    test('keeps dependency-only root matching limited to configured source roots', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ], 'dependency-only'),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/current-rule.ts', 'modified')
                ],
                [
                    1,
                    changedFile('source/rules/subsumed-rule.ts', 'deleted')
                ]
            ]),
            [ 'target/build/source' ]
        );

        assert.deepStrictEqual(result, [ 'source/rules/current-rule.ts' ]);
    });

    test('does not derive the repository root from root-level changelog source files', function () {
        const result = expand(
            packagePlan([ 'README.md' ]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/removed-rule.ts', 'deleted')
                ]
            ]),
            [ 'target/build/source' ]
        );

        assert.deepStrictEqual(result, [ 'README.md' ]);
    });

    test('does not derive ancestor folders from nested changelog source files', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/other/removed-rule.ts', 'deleted')
                ]
            ]),
            [ 'target/build/source' ]
        );

        assert.deepStrictEqual(result, [ 'source/rules/current-rule.ts' ]);
    });

    test('keeps configured generated source roots for deleted generated files', function () {
        const result = expand(
            packagePlan([ 'target/build/source/current-rule.js' ]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('target/build/source/current-rule.js', 'modified')
                ],
                [
                    1,
                    changedFile('target/build/source/subsumed-rule.js', 'deleted')
                ]
            ]),
            [ 'target/build/source' ]
        );

        assert.deepStrictEqual(result, [
            'target/build/source/current-rule.js',
            'target/build/source/subsumed-rule.js'
        ]);
    });

    test('does not add deleted files from pull requests that do not touch selected source files', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ], 'dependency-only'),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/unrelated-rule.ts', 'modified')
                ],
                [
                    1,
                    changedFile('source/rules/subsumed-rule.ts', 'deleted')
                ]
            ])
        );

        assert.deepStrictEqual(result, [ 'source/rules/current-rule.ts' ]);
    });

    test('does not add target-attached deleted files outside the package source roots', function () {
        const result = expand(
            packagePlan([ 'source/rules/current-rule.ts' ], 'dependency-only'),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/current-rule.ts', 'modified')
                ],
                [
                    1,
                    changedFile('source/other/subsumed-rule.ts', 'deleted')
                ]
            ])
        );

        assert.deepStrictEqual(result, [ 'source/rules/current-rule.ts' ]);
    });
}

function registerPureDeleteTests(): void {
    test('adds pure deleted package source files for substantive releases', function () {
        const result = expand(
            packagePlan([]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/removed-rule.ts', 'removed')
                ]
            ])
        );

        assert.deepStrictEqual(result, [ 'source/rules/removed-rule.ts' ]);
    });

    test('does not add pure deleted source files for dependency-only releases', function () {
        const result = expand(
            packagePlan([], 'dependency-only'),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/removed-rule.ts', 'removed')
                ]
            ])
        );

        assert.deepStrictEqual(result, []);
    });

    test('does not add modified source files as pure deletes', function () {
        const result = expand(
            packagePlan([]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules/modified-rule.ts', 'modified')
                ]
            ])
        );

        assert.deepStrictEqual(result, []);
    });

    test('does not add deleted files outside the package source roots', function () {
        const result = expand(
            packagePlan([]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('source/rules-old/removed-rule.ts', 'removed')
                ]
            ])
        );

        assert.deepStrictEqual(result, []);
    });

    test('matches pure deleted source files against every configured source root', function () {
        const result = expand(
            packagePlan([]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('packages/package-a/rules/removed-rule.ts', 'removed')
                ]
            ]),
            [ 'source/rules', 'packages/package-a/rules' ]
        );

        assert.deepStrictEqual(result, [ 'packages/package-a/rules/removed-rule.ts' ]);
    });

    test('matches pure deleted source files when the package source root is the repository root', function () {
        const result = expand(
            packagePlan([]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('removed-rule.ts', 'removed')
                ]
            ]),
            [ '' ]
        );

        assert.deepStrictEqual(result, [ 'removed-rule.ts' ]);
    });

    test('normalizes absolute changed file paths before matching', function () {
        const result = expand(
            packagePlan([]),
            changedFilesByPullRequest([
                [
                    1,
                    changedFile('///source/rules/removed-rule.ts', 'removed')
                ]
            ])
        );

        assert.deepStrictEqual(result, [ 'source/rules/removed-rule.ts' ]);
    });
}

suite('changelog-source-file-history', function () {
    registerRenameTests();
    registerTargetAttachedDeleteTests();
    registerPureDeleteTests();
});
