import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake } from 'sinon';
import { defaultPrLogConfig as defaultPullRequestLogConfiguration } from '@pr-log/core/lib/pr-log-config.js';
import type { PullRequestChangedFile } from '@pr-log/core';
import type { PullRequest, PullRequestWithLabel } from '../changelog/pull-request-log.ts';
import type {
    ChangelogEntryInput,
    FilterPullRequestsByTargetFilesInput,
    RenderGroupedTargetChangelogMarkdownInput,
    RenderTargetChangelogMarkdownInput,
    ResolvePullRequestLabelsOptions
} from '../test-libraries/changelog-handler-fixtures.ts';
import { pullRequestChangedFileFactory } from '../test-libraries/pull-request-log-fixtures.ts';
import { generateChangelogOutputs, type GenerateChangelogInput } from './packtory-changelog.ts';
import type { ReleasePlanPackage } from './packtory-results.ts';

type ChangelogEngine = GenerateChangelogInput['pullRequestLogEngine'];

const reactDependencyMarkdown = '* Update react to 19.0.0 ([#1](https://github.com/owner/repo/pull/1))';

type ChangedPackage = Extract<ReleasePlanPackage, { readonly artifactState: 'changed'; }>;

function releasePackage(overrides: Partial<ChangedPackage>): ChangedPackage {
    return {
        name: 'package-a',
        nextVersion: '1.0.1',
        releaseClassification: 'dependency-only',
        currentGitHead: 'current-head',
        artifactFiles: [ 'dist/index.js' ],
        sourceFiles: [ 'source/package-a.ts' ],
        changelogSourceFiles: [ 'source/package-a.ts' ],
        changelogManifestFields: [],
        changelogDependencyNames: [ '@scope/package' ],
        changelogDependencyUpdates: [ { name: '@scope/package', version: '1.2.3' } ],
        artifactState: 'changed',
        changed: true,
        previousVersion: '1.0.0',
        previousGitHead: undefined,
        latestRegistryMetadata: { version: '1.0.0', gitHead: undefined, publishedAt: undefined },
        changedArtifactFiles: [ 'package.json' ],
        ...overrides
    };
}

function renderPullRequests(pullRequests: readonly ChangelogEntryInput[]): string {
    return pullRequests
        .map(function (pullRequest) {
            if (pullRequest.identifier === undefined) {
                return `* ${pullRequest.title}`;
            }
            return `* ${pullRequest.title} ([#${pullRequest.identifier}](https://github.com/owner/repo/pull/${pullRequest.identifier}))`;
        })
        .join('\n');
}

function testPullRequest(identifier: number, title: string): PullRequest {
    return { identifier, title };
}

function changedFilesByPullRequest(
    entries: readonly (readonly [number, string])[]
): Map<number, PullRequestChangedFile[]> {
    return new Map(
        entries.map(function ([ identifier, filePath ]) {
            return [ identifier, [ pullRequestChangedFileFactory.build({ path: filePath }) ] ];
        })
    );
}

function labelUpgradesByIdentifier(
    upgradeIdentifiers: ReadonlySet<number>
): ChangelogEngine['resolvePullRequestLabels'] {
    return fake(async function (options: ResolvePullRequestLabelsOptions) {
        return options.pullRequests.map(function (pullRequest): PullRequestWithLabel {
            return {
                ...pullRequest,
                label: upgradeIdentifiers.has(pullRequest.identifier) ? 'upgrade' : 'bug'
            };
        });
    });
}

function createEngine(overrides: Partial<ChangelogEngine>): ChangelogEngine {
    const pullRequests: readonly PullRequest[] = [ { identifier: 1, title: 'Fix package' } ];
    return {
        collectMergedPullRequests: fake.resolves(pullRequests),
        filterPullRequestsByTargetFiles: fake(function (input: FilterPullRequestsByTargetFilesInput) {
            return input.pullRequests;
        }),
        readPullRequestChangedFiles: fake.resolves(
            new Map([ [ 1, [ pullRequestChangedFileFactory.build({ path: 'source/package-a.ts' }) ] ] ])
        ),
        renderGroupedTargetChangelog: fake(function (input: RenderGroupedTargetChangelogMarkdownInput) {
            return renderPullRequests(input.targets.flatMap(function (target) {
                return target.mergedPullRequests;
            }));
        }),
        renderTargetChangelog: fake(function (input: RenderTargetChangelogMarkdownInput) {
            return renderPullRequests(input.mergedPullRequests);
        }),
        resolveChangelogBaseReference: fake.resolves({ reference: 'package-a-base' }),
        readPullRequestManifestFields: fake.resolves(new Map([ [ 2, [ 'devDependencies' ] ] ])),
        resolveLatestSemverChangelogBaseReference: fake.resolves({ reference: 'latest-semver' }),
        resolvePullRequestLabels: fake(async function (options: ResolvePullRequestLabelsOptions) {
            return options.pullRequests.map(function (pullRequest): PullRequestWithLabel {
                return { ...pullRequest, label: 'bug' };
            });
        }),
        ...overrides
    };
}

async function generate(
    packages: readonly ReleasePlanPackage[],
    engine: ChangelogEngine
): ReturnType<typeof generateChangelogOutputs> {
    return generateChangelogOutputs({
        packages,
        pullRequestLogEngine: engine,
        changelogSourceFileRootsByPackageName: new Map(),
        githubRepository: 'owner/repo',
        currentDate: new Date('2026-06-13T00:00:00.000Z'),
        explicitBaseReference: undefined,
        ignoredAttributionPaths: [],
        packageTagFormat: undefined,
        pullRequestLogConfiguration: defaultPullRequestLogConfiguration,
        targetScopedLabelPattern: undefined
    });
}

function reactDependencyPackage(): ReleasePlanPackage {
    return releasePackage({
        changelogDependencyNames: [ 'react' ],
        changelogDependencyUpdates: [ { name: 'react', version: '19.0.0' } ]
    });
}

async function generateReactDependencyChangelog(engine: ChangelogEngine): ReturnType<typeof generateChangelogOutputs> {
    return generate([ reactDependencyPackage() ], engine);
}

function eslintUpdateTitle(): string {
    return 'Update dependency eslint to v10.9.0';
}

function eslintUpdatePullRequest(): PullRequest {
    return testPullRequest(2, eslintUpdateTitle());
}

function changedFilesFrom(filePaths: readonly string[]): readonly PullRequestChangedFile[] {
    return filePaths.map(function (filePath) {
        return pullRequestChangedFileFactory.build({ path: filePath });
    });
}

function eslintUpdateChangedFiles(
    filePaths: readonly string[]
): ReadonlyMap<number, readonly PullRequestChangedFile[]> {
    return new Map([ [ 2, changedFilesFrom(filePaths) ] ]);
}

function engineForEslintUpdate(
    changedFilesByPullRequestMap: ReadonlyMap<number, readonly PullRequestChangedFile[]>
): ChangelogEngine {
    return createEngine({
        collectMergedPullRequests: fake.resolves([ eslintUpdatePullRequest() ]),
        filterPullRequestsByTargetFiles: fake.returns([ eslintUpdatePullRequest() ]),
        readPullRequestChangedFiles: fake.resolves(changedFilesByPullRequestMap),
        resolvePullRequestLabels: labelUpgradesByIdentifier(new Set([ 2 ]))
    });
}

function substantiveManifestPackage(changelogSourceFiles: readonly string[]): ReleasePlanPackage {
    return releasePackage({
        releaseClassification: 'substantive',
        changelogSourceFiles,
        changelogDependencyNames: [],
        changelogDependencyUpdates: []
    });
}

async function generateSubstantiveManifestChangelog(
    engine: ChangelogEngine,
    changelogSourceFiles: readonly string[]
): ReturnType<typeof generateChangelogOutputs> {
    return generate([ substantiveManifestPackage(changelogSourceFiles) ], engine);
}

function registerDependencyEntryTests(): void {
    test('omits pull request links for substitution-only dependency entries', async function () {
        const engine = createEngine({});

        const changelog = await generate([ releasePackage({}) ], engine);

        assert.strictEqual(changelog.groupedMarkdown, '* Update @scope/package to 1.2.3');
        assert.strictEqual(changelog.packageMarkdownByName.get('package-a'), '* Update @scope/package to 1.2.3');
    });

    test('preserves pull request links for manifest dependency entries', async function () {
        const filterPullRequestsByTargetFile = fake.resolves(
            new Map([ [ 1, [ pullRequestChangedFileFactory.build({ path: 'package-lock.json' }) ] ] ])
        );
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([ { identifier: 1, title: 'Update React to v19' } ]),
            filterPullRequestsByTargetFiles: fake.returns([]),
            readPullRequestChangedFiles: filterPullRequestsByTargetFile
        });

        const changelog = await generateReactDependencyChangelog(engine);

        assert.strictEqual(changelog.groupedMarkdown, reactDependencyMarkdown);
    });

    test('keeps labeled manifest dependency pull requests for changed artifact dependencies', async function () {
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([ testPullRequest(1, 'Update React to v19') ]),
            filterPullRequestsByTargetFiles: fake.returns([]),
            readPullRequestChangedFiles: fake.resolves(changedFilesByPullRequest([ [ 1, 'package.json' ] ])),
            resolvePullRequestLabels: labelUpgradesByIdentifier(new Set([ 1 ]))
        });

        const changelog = await generateReactDependencyChangelog(engine);

        assert.strictEqual(changelog.groupedMarkdown, reactDependencyMarkdown);
    });

    test('uses manifest dependency pull requests over other package pull requests', async function () {
        const filterPullRequestsByTargetFile = fake.resolves(
            new Map([
                [ 1, [ pullRequestChangedFileFactory.build({ path: 'package-lock.json' }) ] ],
                [ 2, [ pullRequestChangedFileFactory.build({ path: 'source/package-a.ts' }) ] ]
            ])
        );
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([
                { identifier: 1, title: 'Update React to v19' },
                { identifier: 2, title: 'Fix package' }
            ]),
            filterPullRequestsByTargetFiles: fake.returns([ { identifier: 2, title: 'Fix package' } ]),
            readPullRequestChangedFiles: filterPullRequestsByTargetFile
        });

        const changelog = await generateReactDependencyChangelog(engine);

        assert.strictEqual(changelog.groupedMarkdown, reactDependencyMarkdown);
    });

    test('renders dependency updates for substantive package changes', async function () {
        const filterPullRequestsByTargetFile = fake.resolves(
            new Map([
                [ 1, [ pullRequestChangedFileFactory.build({ path: 'source/package-a.ts' }) ] ],
                [ 2, [ pullRequestChangedFileFactory.build({ path: 'package-lock.json' }) ] ]
            ])
        );
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([
                { identifier: 1, title: 'Add feature' },
                { identifier: 2, title: 'Update React to v19' }
            ]),
            filterPullRequestsByTargetFiles: fake.returns([ { identifier: 1, title: 'Add feature' } ]),
            readPullRequestChangedFiles: filterPullRequestsByTargetFile,
            resolvePullRequestLabels: fake(async function (options: ResolvePullRequestLabelsOptions) {
                return options.pullRequests.map(function (pullRequest): PullRequestWithLabel {
                    return {
                        ...pullRequest,
                        label: pullRequest.identifier === 2 ? 'upgrade' : 'bug'
                    };
                });
            })
        });

        const changelog = await generate(
            [
                releasePackage({
                    releaseClassification: 'substantive',
                    changelogDependencyNames: [ '@scope/package', 'react' ],
                    changelogDependencyUpdates: [
                        { name: '@scope/package', version: '1.2.3' },
                        { name: 'react', version: '19.0.0' }
                    ]
                })
            ],
            engine
        );

        assert.strictEqual(
            changelog.groupedMarkdown,
            [
                '* Add feature ([#1](https://github.com/owner/repo/pull/1))',
                '* Update @scope/package to 1.2.3',
                '* Update React to v19 ([#2](https://github.com/owner/repo/pull/2))'
            ]
                .join('\n')
        );
    });
}

function registerManifestDependencyFilterTests(): void {
    test('omits unrelated manifest-only dependency updates for substantive package changes', async function () {
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([
                testPullRequest(1, 'Add feature'),
                testPullRequest(2, 'Update dependency eslint to v10.9.0')
            ]),
            filterPullRequestsByTargetFiles: fake.returns([
                testPullRequest(1, 'Add feature'),
                testPullRequest(2, 'Update dependency eslint to v10.9.0')
            ]),
            readPullRequestChangedFiles: fake.resolves(changedFilesByPullRequest([
                [ 1, 'source/package-a.ts' ],
                [ 2, 'package.json' ]
            ])),
            resolvePullRequestLabels: labelUpgradesByIdentifier(new Set([ 2 ]))
        });

        const changelog = await generate(
            [
                releasePackage({
                    releaseClassification: 'substantive',
                    changelogSourceFiles: [ 'package.json', 'source/package-a.ts' ],
                    changelogDependencyNames: [],
                    changelogDependencyUpdates: []
                })
            ],
            engine
        );

        assert.strictEqual(changelog.groupedMarkdown, '* Add feature ([#1](https://github.com/owner/repo/pull/1))');
    });

    test('keeps unrelated dependency updates that also touch package source files', async function () {
        const changelog = await generateSubstantiveManifestChangelog(
            engineForEslintUpdate(eslintUpdateChangedFiles([ 'package.json', 'source/package-a.ts' ])),
            [ 'package.json', 'source/package-a.ts' ]
        );

        assert.strictEqual(
            changelog.groupedMarkdown,
            '* Update dependency eslint to v10.9.0 ([#2](https://github.com/owner/repo/pull/2))'
        );
    });

    test('omits manifest dependency updates when remaining changed files are unrelated', async function () {
        const changelog = await generateSubstantiveManifestChangelog(
            engineForEslintUpdate(eslintUpdateChangedFiles([ 'package.json', 'documentation/readme.md' ])),
            [ 'package.json', 'source/package-a.ts' ]
        );

        assert.partialDeepStrictEqual(changelog, {
            groupedMarkdown: '',
            packageNamesWithoutChangelogEntries: [ 'package-a' ]
        });
    });

    test('keeps pull requests that change a published manifest field', async function () {
        const engine = {
            ...engineForEslintUpdate(eslintUpdateChangedFiles([ 'package.json' ])),
            readPullRequestManifestFields: fake.resolves(new Map([ [ 2, [ 'engines' ] ] ]))
        };
        const publishedPackage = releasePackage({
            releaseClassification: 'substantive',
            changelogSourceFiles: [ 'package.json' ],
            changelogManifestFields: [ 'engines' ],
            changelogDependencyNames: [],
            changelogDependencyUpdates: []
        });

        const changelog = await generate([ publishedPackage ], engine);

        assert.strictEqual(
            changelog.groupedMarkdown,
            '* Update dependency eslint to v10.9.0 ([#2](https://github.com/owner/repo/pull/2))'
        );
    });

    test('reads manifest fields since the changelog base reference', async function () {
        const readPullRequestManifestFields = fake.resolves(new Map());

        await generate([ releasePackage({}) ], createEngine({ readPullRequestManifestFields }));

        assert.deepStrictEqual(readPullRequestManifestFields.firstCall.args, [ { baseReference: 'package-a-base' } ]);
    });

    test('keeps dependency update pull requests when changed file data is unavailable', async function () {
        const changelog = await generateSubstantiveManifestChangelog(
            engineForEslintUpdate(new Map()),
            [ 'package.json' ]
        );

        assert.strictEqual(
            changelog.groupedMarkdown,
            '* Update dependency eslint to v10.9.0 ([#2](https://github.com/owner/repo/pull/2))'
        );
    });

    test('keeps manifest dependency pull requests without current dependency versions', async function () {
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([ testPullRequest(2, 'Remove React') ]),
            filterPullRequestsByTargetFiles: fake.returns([]),
            readPullRequestChangedFiles: fake.resolves(changedFilesByPullRequest([ [ 2, 'package-lock.json' ] ])),
            resolvePullRequestLabels: labelUpgradesByIdentifier(new Set([ 2 ]))
        });

        const changelog = await generate(
            [
                releasePackage({
                    releaseClassification: 'substantive',
                    changelogDependencyNames: [ 'react' ],
                    changelogDependencyUpdates: []
                })
            ],
            engine
        );

        assert.strictEqual(
            changelog.groupedMarkdown,
            '* Remove React ([#2](https://github.com/owner/repo/pull/2))'
        );
    });

    test('keeps labeled manifest dependency pull requests without current dependency versions', async function () {
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([
                testPullRequest(1, 'Update Vue to 3.0.0'),
                testPullRequest(2, 'Remove React')
            ]),
            filterPullRequestsByTargetFiles: fake.returns([]),
            readPullRequestChangedFiles: fake.resolves(changedFilesByPullRequest([
                [ 1, 'package-lock.json' ],
                [ 2, 'package-lock.json' ]
            ])),
            resolvePullRequestLabels: labelUpgradesByIdentifier(new Set([ 1, 2 ]))
        });

        const changelog = await generate(
            [
                releasePackage({
                    releaseClassification: 'substantive',
                    changelogDependencyNames: [ 'react', 'vue' ],
                    changelogDependencyUpdates: [ { name: 'vue', version: '3.0.0' } ]
                })
            ],
            engine
        );

        assert.strictEqual(
            changelog.groupedMarkdown,
            [
                '* Update Vue to 3.0.0 ([#1](https://github.com/owner/repo/pull/1))',
                '* Remove React ([#2](https://github.com/owner/repo/pull/2))'
            ]
                .join('\n')
        );
    });

    test('renders substantive dependency updates without attributed pull requests', async function () {
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves([]),
            filterPullRequestsByTargetFiles: fake.returns([]),
            readPullRequestChangedFiles: fake.resolves(new Map()),
            resolvePullRequestLabels: fake.resolves([])
        });

        const changelog = await generate(
            [
                releasePackage({
                    releaseClassification: 'substantive'
                })
            ],
            engine
        );

        assert.partialDeepStrictEqual(changelog, {
            groupedMarkdown: '* Update @scope/package to 1.2.3',
            packageNamesWithoutChangelogEntries: []
        });
    });

    test('includes generated package manifest metadata pull requests for every attributed package', async function () {
        const pullRequests: readonly PullRequest[] = [ { identifier: 697, title: 'Align Node engines with CI' } ];
        const renderGroupedTargetChangelog = fake(function (input: RenderGroupedTargetChangelogMarkdownInput) {
            return renderPullRequests(input.targets.flatMap(function (target) {
                return target.mergedPullRequests;
            }));
        });
        const filterPullRequestsByTargetFile = fake.resolves(
            new Map([ [ 697, [ pullRequestChangedFileFactory.build({ path: 'package.json' }) ] ] ])
        );
        const engine = createEngine({
            collectMergedPullRequests: fake.resolves(pullRequests),
            filterPullRequestsByTargetFiles: fake(function (input: FilterPullRequestsByTargetFilesInput) {
                return input.targetSourceFiles.includes('package.json') ? input.pullRequests : [];
            }),
            readPullRequestChangedFiles: filterPullRequestsByTargetFile,
            renderGroupedTargetChangelog,
            resolvePullRequestLabels: fake(async function (options: ResolvePullRequestLabelsOptions) {
                return options.pullRequests.map(function (pullRequest): PullRequestWithLabel {
                    return { ...pullRequest, label: 'build' };
                });
            })
        });

        await generateChangelogOutputs({
            packages: [
                releasePackage({
                    name: 'pr-log',
                    nextVersion: '6.4.2',
                    releaseClassification: 'substantive',
                    changelogSourceFiles: [ 'package.json' ],
                    changelogDependencyNames: [],
                    changelogDependencyUpdates: []
                }),
                releasePackage({
                    name: '@pr-log/core',
                    nextVersion: '0.0.5',
                    releaseClassification: 'substantive',
                    changelogSourceFiles: [ 'package.json' ],
                    changelogDependencyNames: [],
                    changelogDependencyUpdates: []
                })
            ],
            pullRequestLogEngine: engine,
            changelogSourceFileRootsByPackageName: new Map(),
            githubRepository: 'enormora/pr-log',
            currentDate: new Date('2026-06-13T00:00:00.000Z'),
            explicitBaseReference: undefined,
            ignoredAttributionPaths: [],
            packageTagFormat: undefined,
            pullRequestLogConfiguration: {
                ...defaultPullRequestLogConfiguration,
                validLabels: new Map([ ...defaultPullRequestLogConfiguration.validLabels, [
                    'build',
                    'Build-Related'
                ] ])
            },
            targetScopedLabelPattern: undefined
        });

        assert.deepStrictEqual(renderGroupedTargetChangelog.firstCall.args[0].targets, [
            {
                targetName: 'pr-log',
                unreleased: false,
                versionNumber: '6.4.2',
                mergedPullRequests: [ { identifier: 697, title: 'Align Node engines with CI', label: 'build' } ]
            },
            {
                targetName: '@pr-log/core',
                unreleased: false,
                versionNumber: '0.0.5',
                mergedPullRequests: [ { identifier: 697, title: 'Align Node engines with CI', label: 'build' } ]
            }
        ]);
    });
}

suite('packtory-changelog dependency updates', function () {
    registerDependencyEntryTests();
    registerManifestDependencyFilterTests();
});
