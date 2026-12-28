import assert from 'node:assert';
import { stripVTControlCharacters } from 'node:util';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { Result } from 'true-myth';
import { assertDeepSubset } from '../../test-libraries/deep-subset-assertion.ts';
import type { Packtory } from '../../packtory/packtory-results.ts';
import { createConfigurationLoaderStub } from '../../test-libraries/handler-stub-fixtures.ts';
import { createPackageReleaseDiff, textModifiedFileFactory } from '../../test-libraries/release-diff-fixtures.ts';
import { runReleaseDiffHandler, type ReleaseDiffHandlerDependencies } from './release-diff-handler.ts';

type ReleaseDiffOutcome = Awaited<ReturnType<Packtory['diffAgainstLatestPublished']>>;

function spinnerRendererCapturing(stopAll: SinonSpy): ReleaseDiffHandlerDependencies['spinnerRenderer'] {
    return {
        stopAll() {
            stopAll();
        }
    };
}

function packtoryStub(outcome: ReleaseDiffOutcome): ReleaseDiffHandlerDependencies['packtory'] {
    return { diffAgainstLatestPublished: fake.resolves(outcome) };
}

function releaseDiffOutcome(overrides: Partial<ReleaseDiffOutcome> = {}): ReleaseDiffOutcome {
    return {
        getReport() {
            return {
                schemaVersion: 1,
                generatedAt: '2026-05-19T00:00:00.000Z',
                packages: {},
                aggregate: { crossBundleLinks: [] }
            };
        },
        result: Result.ok([ createPackageReleaseDiff() ]),
        ...overrides
    };
}

type Spies = {
    readonly log: SinonSpy;
    readonly pageOutput: SinonSpy;
    readonly stopAll: SinonSpy;
};

function dependenciesWith(
    outcome: ReleaseDiffOutcome,
    spies: Spies,
    flags: ReleaseDiffHandlerDependencies['flags'] = { filesOnly: false, packageName: undefined }
): ReleaseDiffHandlerDependencies {
    return {
        log(message) {
            spies.log(message);
        },
        pageOutput: spies.pageOutput,
        packtory: packtoryStub(outcome),
        spinnerRenderer: spinnerRendererCapturing(spies.stopAll),
        configurationLoader: createConfigurationLoaderStub(),
        flags
    };
}

function makeSpies(): Spies {
    return { log: fake(), pageOutput: fake.resolves(undefined), stopAll: fake() };
}

suite('release-diff-handler', function () {
    test('returns 0 on success and pages the inline terminal output', async function () {
        const spies = makeSpies();

        const code = await runReleaseDiffHandler(dependenciesWith(releaseDiffOutcome(), spies));

        assert.strictEqual(code, 0);
        assert.strictEqual(spies.pageOutput.callCount, 1);
    });

    test('calls spinnerRenderer.stopAll both immediately after the build (so the spinner stops before paging) and again in the finally block', async function () {
        const spies = makeSpies();
        await runReleaseDiffHandler(dependenciesWith(releaseDiffOutcome(), spies));
        assert.strictEqual(spies.stopAll.callCount, 2);
    });

    test('calls spinnerRenderer.stopAll in the finally block when the build path throws unexpectedly', async function () {
        const spies = makeSpies();
        const throwingPacktory: ReleaseDiffHandlerDependencies['packtory'] = {
            diffAgainstLatestPublished: fake.rejects(new Error('boom'))
        };

        try {
            await runReleaseDiffHandler({
                log(message) {
                    spies.log(message);
                },
                pageOutput: spies.pageOutput,
                packtory: throwingPacktory,
                spinnerRenderer: spinnerRendererCapturing(spies.stopAll),
                configurationLoader: createConfigurationLoaderStub(),
                flags: { filesOnly: false, packageName: undefined }
            });
            assert.fail('expected the handler to rethrow');
        } catch (error) {
            assert.ok(error instanceof Error);
            assert.strictEqual(error.message, 'boom');
        }
        assert.strictEqual(spies.stopAll.callCount, 1);
    });

    test('returns 1 and routes through the failure-only renderer when the result is a non-previewable failure', async function () {
        const spies = makeSpies();
        const outcome = releaseDiffOutcome({
            result: Result.err({ type: 'configuration', issues: [ 'invalid config' ] })
        });

        const code = await runReleaseDiffHandler(dependenciesWith(outcome, spies));

        assert.strictEqual(code, 1);
        assertDeepSubset(spies, {
            pageOutput: {
                callCount: 0
            },
            log: {
                callCount: 1
            }
        });
        const loggedMessage = spies.log.firstCall.args[0] as string;
        assert.match(loggedMessage, /Configuration issues/u);
        assert.ok(!loggedMessage.endsWith('\n'), 'expected failure-only log to be trimEnd-ed');
    });

    test('returns 1, pages the partially succeeded packages, and logs the failures', async function () {
        const spies = makeSpies();
        const outcome = releaseDiffOutcome({
            result: Result.err({
                skipped: [],
                type: 'partial',
                succeeded: [ {
                    name: 'package-a',
                    state: 'first-publish',
                    versionTransition: '(unpublished) -> 1.0.0',
                    previousVersionLabel: '(unpublished)',
                    files: { added: [], removed: [], modified: [], unchanged: [] }
                } ],
                failures: [ new Error('failed package') ]
            })
        });

        const code = await runReleaseDiffHandler(dependenciesWith(outcome, spies));

        assert.strictEqual(code, 1);
        assertDeepSubset(spies, {
            pageOutput: {
                callCount: 1
            },
            log: {
                callCount: 1
            }
        });
        assert.strictEqual(
            stripVTControlCharacters(spies.log.firstCall.args[0] as string),
            'Packtory release diff [vs registry latest]\nPackage failures\n- failed package'
        );
        const pagedMessage = spies.pageOutput.firstCall.args[0] as string;
        assert.match(pagedMessage, /package-a/u);
        assert.match(pagedMessage, /\[first publish\]/u);
    });

    test('passes files-only mode into the terminal renderer', async function () {
        const spies = makeSpies();
        const modifiedFile = textModifiedFileFactory.build();
        const outcome = releaseDiffOutcome({
            result: Result.ok([
                createPackageReleaseDiff({
                    files: {
                        added: [],
                        removed: [],
                        modified: [ modifiedFile ],
                        unchanged: []
                    }
                })
            ])
        });

        const code = await runReleaseDiffHandler(
            dependenciesWith(outcome, spies, { filesOnly: true, packageName: undefined })
        );

        assert.strictEqual(code, 0);
        const pagedMessage = stripVTControlCharacters(spies.pageOutput.firstCall.args[0] as string);
        assert.match(pagedMessage, /~ package\.json \(32 B -> 35 B\)/u);
        assert.doesNotMatch(pagedMessage, /@@ -1,1 \+1,1 @@/u);
        assert.doesNotMatch(pagedMessage, /-"version": "1\.0\.0"/u);
    });
});
