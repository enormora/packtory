import assert from 'node:assert';
import { fake } from 'sinon';
import { Result } from 'true-myth';
import type { Packtory, ReleasePlanPackage } from '../packtory/packtory-results.ts';
import {
    runReleasePullRequestHandler,
    type ReleasePullRequestHandlerDependencies
} from '../command-line-interface/runner/release-pull-request-handler.ts';
import type {
    ReleasePullRequestGitHubClient
} from '../command-line-interface/runner/release-pull-request-github-client.ts';
import { createBuildReportFixture } from './preview-fixtures.ts';
import { createFakeFileManager, type FakeFileManager } from './fake-file-manager.ts';
import {
    createReleasePullRequestClient,
    createReleasePullRequestConfiguration
} from './runner-test-support.ts';
import { pullRequestChangedFileFactory } from './pull-request-log-fixtures.ts';

type ChangedReleasePackage = Extract<ReleasePlanPackage, { readonly artifactState: 'changed'; }>;

function createReleasePackage(): ChangedReleasePackage {
    return {
        name: 'package',
        previousVersion: '1.0.0',
        nextVersion: '1.0.1',
        artifactState: 'changed' as const,
        releaseClassification: 'substantive' as const,
        changed: true,
        previousGitHead: undefined,
        currentGitHead: 'current-head',
        latestRegistryMetadata: { version: '1.0.0', publishedAt: undefined, gitHead: undefined },
        artifactFiles: [ 'dist/index.js' ],
        changedArtifactFiles: [ 'dist/index.js' ],
        sourceFiles: [ 'source/index.ts' ],
        changelogSourceFiles: [ 'source/index.ts' ],
        changelogManifestFields: [],
        changelogDependencyNames: [],
        changelogDependencyUpdates: []
    };
}

function unchangedReleasePackage(): ReleasePlanPackage {
    return {
        ...createReleasePackage(),
        artifactState: 'unchanged',
        changed: false,
        releaseClassification: 'unchanged',
        changedArtifactFiles: []
    };
}

async function unusedPacktoryMethod(): Promise<never> {
    throw new Error('unused packtory method');
}

type ReleaseChangelogEngine = ReturnType<ReleasePullRequestHandlerDependencies['createPullRequestLogEngine']>;
type ReleaseChangelogEngineOverrides = Partial<ReleaseChangelogEngine>;

function createReleaseChangelogEngine(overrides: ReleaseChangelogEngineOverrides = {}): ReleaseChangelogEngine {
    return {
        collectMergedPullRequests: fake.resolves([ { identifier: 1, title: 'Fix package' } ]),
        filterPullRequestsByTargetFiles: fake.returns([ { identifier: 1, title: 'Fix package' } ]),
        readPullRequestLabels: fake.resolves(new Map([ [ 1, [ 'bug' ] ] ])),
        readPullRequestChangedFiles: fake.resolves(
            new Map([ [ 1, [ pullRequestChangedFileFactory.build({ path: 'source/index.ts' }) ] ] ])
        ),
        extractChangelogReleaseSection: fake(function (): never {
            throw new Error('unexpected changelog section extraction');
        }),
        resolveVersionNumber: fake.returns('1.0.1'),
        renderChangelog: fake.returns('## 1.0.1\n\n* Fix package (#1)\n'),
        renderGroupedTargetChangelog: fake.returns('## 1.0.1\n\n* Fix package (#1)\n'),
        renderTargetChangelog: fake.returns('## 1.0.1\n\n* Fix package (#1)\n'),
        resolveChangelogBaseReference: fake.resolves({ reference: 'pkg@1.0.0' }),
        readPullRequestManifestFields: fake.resolves(new Map()),
        resolveLatestSemverChangelogBaseReference: fake.resolves({ reference: '1.0.0' }),
        resolvePullRequestLabels: fake.resolves([ { identifier: 1, label: 'bug', title: 'Fix package' } ]),
        updateChangelog: fake.returns('updated changelog'),
        ...overrides
    };
}

export function createEmptyReleaseChangelogEngine(): ReleaseChangelogEngine {
    return createReleaseChangelogEngine({
        collectMergedPullRequests: fake.resolves([]),
        filterPullRequestsByTargetFiles: fake.returns([]),
        renderGroupedTargetChangelog: fake.returns(''),
        renderTargetChangelog: fake.returns(''),
        resolvePullRequestLabels: fake.resolves([])
    });
}

export async function rejectWithUnknown(reason: unknown): Promise<never> {
    return new Promise(function (_resolve, reject) {
        Reflect.apply(reject, undefined, [ reason ]);
    });
}

export function createPacktoryWithPlan(
    planReleaseAgainstLatestPublished: Packtory['planReleaseAgainstLatestPublished']
): Packtory {
    return {
        analyzeReleaseAgainstLatestPublished: unusedPacktoryMethod,
        buildAndPublishAll: unusedPacktoryMethod,
        diffAgainstLatestPublished: unusedPacktoryMethod,
        inspectPackageDependencies: unusedPacktoryMethod,
        inspectPackageFiles: unusedPacktoryMethod,
        inspectPackageSymbols: unusedPacktoryMethod,
        inspectPackageSideEffects: unusedPacktoryMethod,
        inspectPackageTree: unusedPacktoryMethod,
        packAllPackages: unusedPacktoryMethod,
        packPackage: unusedPacktoryMethod,
        planReleaseAgainstLatestPublished,
        resolveAndLinkAll: unusedPacktoryMethod
    };
}

export type CreatedReleasePullRequestDependencies = {
    readonly dependencies: ReleasePullRequestHandlerDependencies;
    readonly fileManager: FakeFileManager;
    readonly log: ReturnType<typeof fake>;
};

export function createDependencies(
    overrides: Readonly<Partial<ReleasePullRequestHandlerDependencies>> = {}
): CreatedReleasePullRequestDependencies {
    const log = fake();
    const fileManager = createFakeFileManager();
    let workflowRunLookupCount = 0;
    const releasePullRequestClient = createReleasePullRequestClient({
        createOrUpdateReleasePullRequest: fake.resolves(12),
        findDispatchedWorkflowRun: fake(async function () {
            workflowRunLookupCount += 1;
            return workflowRunLookupCount === 1
                ? { event: 'workflow_dispatch' as const, observedRunIdentifiers: [ 1 ], runIdentifier: 1 }
                : { event: 'workflow_dispatch' as const, observedRunIdentifiers: [ 1, 2 ], runIdentifier: 2 };
        }),
        getPullRequest: fake.resolves({
            author: 'github-actions[bot]',
            baseReference: 'main',
            changedFiles: [ 'CHANGELOG.md' ],
            headReference: 'release/packtory',
            headRepository: 'owner/repo',
            labels: [ 'release' ],
            mergeCommitHash: 'merge-sha',
            merged: true,
            number: 12,
            subject: 'Release packages',
            title: 'Prepare release'
        }),
        getPullRequestHead: fake.resolves({
            author: 'github-actions[bot]',
            changedFiles: [ 'CHANGELOG.md' ],
            headReference: 'release/packtory',
            labels: [ 'release' ],
            parentHashes: [ 'main-head' ],
            subject: 'Release packages',
            title: 'Prepare release'
        }),
        readWorkflowRunResult: fake.resolves({
            conclusion: 'success',
            databaseIdentifier: 1,
            address: 'https://github.com/enormora/packtory/actions/runs/1',
            jobs: [ { conclusion: 'success', name: 'Node.js', address: 'https://run/job' } ]
        })
    });
    const unchangedPackage = unchangedReleasePackage();
    const dependencies: ReleasePullRequestHandlerDependencies = {
        createPullRequestLogEngine: fake.returns(createReleaseChangelogEngine()),
        createReleasePullRequestGitHubClient: fake.returns(releasePullRequestClient),
        currentDate() {
            return new Date('2026-06-13T00:00:00.000Z');
        },
        fileManager,
        flags: { command: 'authorize-publish', releasePullRequestNumber: undefined },
        log(message) {
            log(message);
        },
        packtory: createPacktoryWithPlan(
            fake.resolves({
                result: Result.ok({ packages: [ unchangedPackage ] }),
                getReport() {
                    return createBuildReportFixture();
                }
            })
        ),
        readEnvironmentVariable(name) {
            return { GH_TOKEN: 'token', GITHUB_REPOSITORY: 'owner/repo', GITHUB_SHA: 'merge-sha' }[name];
        },
        async readPackageInformation() {
            return { repository: { url: 'https://github.com/owner/repo' } };
        },
        sleep: fake.resolves(undefined),
        spinnerRenderer: { stopAll: fake() },
        configurationLoader: { load: fake.resolves(createReleasePullRequestConfiguration()) },
        trace: false,
        workingDirectory: '/repo',
        ...overrides
    };
    return { dependencies, fileManager, log };
}

export function createReleaseContentDependencies(
    overrides: Readonly<Partial<ReleasePullRequestHandlerDependencies>> = {}
): CreatedReleasePullRequestDependencies {
    const buildAllPackages = fake.resolves({
        result: Result.ok({
            packages: [ createReleasePackage(), { ...unchangedReleasePackage(), name: 'unchanged' } ]
        }),
        getReport() {
            return createBuildReportFixture();
        }
    });
    const packtory = createPacktoryWithPlan(
        buildAllPackages
    );
    return createDependencies({
        flags: { command: 'maintain', noDryRun: true, releasePullRequestNumber: undefined },
        packtory,
        ...overrides
    });
}

function createValidationFileManager(event: unknown): ReleasePullRequestHandlerDependencies['fileManager'] {
    return createFakeFileManager({
        simulatedReadFileResponses: [ { value: JSON.stringify(event) } ]
    });
}

export function createValidationEnvironment(
    eventName: string
): ReleasePullRequestHandlerDependencies['readEnvironmentVariable'] {
    return function (name) {
        return {
            GH_TOKEN: 'token',
            GITHUB_EVENT_NAME: eventName,
            GITHUB_EVENT_PATH: '/github-event.json',
            GITHUB_REPOSITORY: 'owner/repo',
            GITHUB_SHA: 'merge-sha'
        }[name];
    };
}

type ReleasePullRequestClientOverrides = Parameters<typeof createReleasePullRequestClient>[0];

export function createValidationDependencies(
    eventName: string,
    event: unknown,
    clientOverrides: ReleasePullRequestClientOverrides = {},
    overrides: Readonly<Partial<ReleasePullRequestHandlerDependencies>> = {}
): CreatedReleasePullRequestDependencies {
    return createDependencies({
        createReleasePullRequestGitHubClient: fake.returns(createReleasePullRequestClient(clientOverrides)),
        fileManager: createValidationFileManager(event),
        flags: { command: 'validate', releasePullRequestNumber: undefined },
        readEnvironmentVariable: createValidationEnvironment(eventName),
        ...overrides
    });
}

export function createMergedReleasePullRequestClient(): ReleasePullRequestGitHubClient {
    return createReleasePullRequestClient({
        listCommitPullRequests: fake.resolves([ {
            author: 'github-actions[bot]',
            baseReference: 'main',
            changedFiles: [ 'CHANGELOG.md' ],
            headReference: 'release/packtory',
            headRepository: 'owner/repo',
            labels: [ 'release' ],
            mergeCommitHash: 'merge-sha',
            merged: true,
            number: 12,
            subject: 'Release packages',
            title: 'Prepare release'
        } ])
    });
}

export function createPullRequestHead(
    overrides: Readonly<Record<string, unknown>> = {}
): Readonly<Record<string, unknown>> {
    return {
        author: 'github-actions[bot]',
        changedFiles: [ 'CHANGELOG.md' ],
        headReference: 'release/packtory',
        labels: [ 'release' ],
        parentHashes: [ 'main-head' ],
        subject: 'Release packages',
        title: 'Prepare release',
        ...overrides
    };
}

export function createMergeGroupAncestryTest(
    parentHash: string,
    expectedExitCode: number,
    expectedMessage: string
): () => Promise<void> {
    return async function () {
        const listCommitPullRequests = fake.resolves([ { number: 12 } ]);
        const getPullRequestHead = fake.resolves(createPullRequestHead({ parentHashes: [ parentHash ] }));
        const { dependencies, log } = createValidationDependencies(
            'merge_group',
            { merge_group: { base_sha: 'base-sha', head_sha: 'head-sha' } },
            { getPullRequestHead, listCommitPullRequests }
        );

        assert.strictEqual(await runReleasePullRequestHandler(dependencies), expectedExitCode);
        assert.strictEqual(listCommitPullRequests.firstCall.args[0], 'head-sha');
        assert.strictEqual(getPullRequestHead.firstCall.args[0], 12);
        assert.strictEqual(log.lastCall.args[0], expectedMessage);
    };
}

type ReleasePullRequestUpdateAssertion = {
    readonly createCommitOnBranch: ReturnType<typeof fake>;
    readonly createOrUpdateReleasePullRequest: ReturnType<typeof fake>;
    readonly fileManager: FakeFileManager;
    readonly log: ReturnType<typeof fake>;
};

export function assertReleasePullRequestWasUpdated(input: ReleasePullRequestUpdateAssertion): void {
    assert.deepStrictEqual(input.fileManager.getAllWriteFileCalls(), []);
    assert.deepStrictEqual(input.createCommitOnBranch.firstCall.args[0], {
        additions: [
            {
                contents: Buffer.from('updated changelog', 'utf8').toString('base64'),
                path: 'CHANGELOG.md'
            }
        ],
        branch: 'release/packtory',
        expectedHeadObjectIdentifier: 'main-head',
        message: 'Release packages'
    });
    assert.deepStrictEqual(input.createOrUpdateReleasePullRequest.firstCall.args[0], {
        baseBranch: 'main',
        body: 'Updates changelogs for the next release.',
        label: 'release',
        releaseBranch: 'release/packtory',
        title: 'Prepare release'
    });
    assert.strictEqual(input.log.lastCall.args[0], 'Release PR #12 points at signed-release-head');
}
