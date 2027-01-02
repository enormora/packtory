import assert from 'node:assert';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath as fileAddressToPath } from 'node:url';
import { suite, test } from 'mocha';

import {
    continuousIntegrationRunsPath,
    createBaseEnvironment,
    createBaseRoutes,
    createEntryPointScriptDependencies,
    createReleaseGateRoutes,
    getContinuousIntegrationRunsPath,
    pullsPath,
    readTestCheckoutHead,
    runEntryPointScript,
    timelinePath,
    withGitHubApplicationProgrammingInterfaceServer
} from '../../source/test-libraries/github-release-gate-test-support.ts';
import { withDeadline } from '../../source/test-libraries/with-deadline.ts';

const entryPointPath = fileAddressToPath(
    new URL('../../source/packages/github-release-gate/github-release-gate.entry-point.ts', import.meta.url)
);

const ignoredBuildFolder = fileAddressToPath(new URL('../../target/', import.meta.url));

const entryPointScriptDeadlineMilliseconds = 10_000;
const entryPointServerDeadlineMilliseconds = 12_000;

function minutesBefore(timestamp: number, minutes: number): string {
    const date = new Date(timestamp - minutes * 60 * 1000);
    return date.toISOString();
}

suite('github-release-gate-cli-runner', function () {
    const staleCheckoutScenarios = [ {
        name: 'omitted',
        assertedHead: undefined,
        error: /Checked-out commit .+ differs from main HEAD abc123\. Retry from main\./u
    }, {
        name: 'the new main commit',
        assertedHead: 'abc123',
        error: /CHECKED_OUT_HEAD_HASH abc123 differs from checked-out commit/u
    } ];
    for (const scenario of staleCheckoutScenarios) {
        test(`CLI rejects a stale checkout when CHECKED_OUT_HEAD_HASH is ${scenario.name}`, async function () {
            await withGitHubApplicationProgrammingInterfaceServer(
                { ...createBaseRoutes(), [continuousIntegrationRunsPath]: { body: { workflow_runs: [] } } },
                async function (applicationProgrammingInterfaceBaseAddress) {
                    const result = await runEntryPointScript(
                        entryPointPath,
                        createBaseEnvironment({
                            CHECKED_OUT_HEAD_HASH: scenario.assertedHead,
                            GITHUB_API_BASE_URL: applicationProgrammingInterfaceBaseAddress
                        })
                    );

                    const outcome = { exitCode: result.exitCode, hasExpectedError: scenario.error.test(result.output) };
                    assert.deepStrictEqual(outcome, { exitCode: 1, hasExpectedError: true }, result.output);
                }
            );
        });
    }

    test('CLI fails when Git is unavailable on PATH', async function () {
        const environment = createBaseEnvironment({ GITHUB_API_BASE_URL: 'http://127.0.0.1:1', PATH: '' });
        const result = await runEntryPointScript(entryPointPath, environment);

        assert.deepStrictEqual(result, {
            exitCode: 1,
            output: 'Cannot read Git HEAD. Run the release gate from a repository checkout.\n'
        });
    });

    test('CLI entry point exits with code 0 and writes the output file on success', async function () {
        const head = await readTestCheckoutHead();
        const now = Date.now();
        const routes = {
            ...createReleaseGateRoutes(head),
            [getContinuousIntegrationRunsPath(head)]: {
                body: {
                    workflow_runs: [ {
                        conclusion: 'success',
                        event: 'push',
                        head_sha: head,
                        html_url: 'https://github.com/enormora/packtory/actions/runs/1',
                        status: 'completed',
                        updated_at: minutesBefore(now, 10)
                    } ]
                }
            },
            [pullsPath]: {
                body: [ {
                    created_at: minutesBefore(now, 8),
                    html_url: 'https://github.com/enormora/packtory/pull/1',
                    number: 1
                } ]
            },
            [timelinePath]: {
                body: [ {
                    committer: {
                        date: minutesBefore(now, 5)
                    },
                    created_at: null,
                    event: 'committed'
                } ]
            }
        };
        await withDeadline(
            withGitHubApplicationProgrammingInterfaceServer(
                routes,
                async function (applicationProgrammingInterfaceBaseAddress) {
                    const result = await withDeadline(
                        runEntryPointScript(
                            entryPointPath,
                            createBaseEnvironment({
                                GITHUB_API_BASE_URL: applicationProgrammingInterfaceBaseAddress
                            })
                        ),
                        'runEntryPointScript',
                        entryPointScriptDeadlineMilliseconds
                    );
                    assert.strictEqual(result.exitCode, 0);
                    assert.match(result.output, /should_publish=false/u);
                    assert.match(result.output, /reason=activity_not_stale/u);
                }
            ),
            'withGitHubApplicationProgrammingInterfaceServer',
            entryPointServerDeadlineMilliseconds
        );
    });

    test('CLI loads the configuration from a checkout folder with URL syntax in its name', async function () {
        await mkdir(ignoredBuildFolder, { recursive: true });
        const checkoutFolder = await mkdtemp(path.join(ignoredBuildFolder, 'release-gate-checkout-#%20-'));
        try {
            await writeFile(
                path.join(checkoutFolder, 'packtory.config.js'),
                'export function buildConfiguration() { throw new Error("configuration from checkout folder"); }'
            );
            const routes = createReleaseGateRoutes(await readTestCheckoutHead());

            const result = await withGitHubApplicationProgrammingInterfaceServer(routes, async function (address) {
                return await runEntryPointScript(
                    entryPointPath,
                    createBaseEnvironment({ GITHUB_API_BASE_URL: address }),
                    createEntryPointScriptDependencies(checkoutFolder)
                );
            });

            assert.deepStrictEqual(result, { exitCode: 1, output: 'configuration from checkout folder\n' });
        } finally {
            await rm(checkoutFolder, { recursive: true });
        }
    });

    test('CLI entry point exits with code 1 on configuration errors', async function () {
        const result = await withDeadline(
            runEntryPointScript(entryPointPath, {
                GITHUB_REPOSITORY: 'enormora/packtory'
            }),
            'runEntryPointScript',
            entryPointScriptDeadlineMilliseconds
        );
        assert.strictEqual(result.exitCode, 1);
        assert.match(result.output, /Missing GITHUB_TOKEN environment variable/u);
    });
});
