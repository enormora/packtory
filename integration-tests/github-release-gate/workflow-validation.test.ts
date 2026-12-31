import assert from 'node:assert';
import { fileURLToPath as fileAddressToPath } from 'node:url';
import { suite, test } from 'mocha';
import {
    continuousIntegrationWorkflowPath,
    createBaseEnvironment,
    createReleaseGateRoutes,
    getContinuousIntegrationRunsPath,
    readTestCheckoutHead,
    runEntryPointScript,
    withGitHubApplicationProgrammingInterfaceServer
} from '../../source/test-libraries/github-release-gate-test-support.ts';

const entryPointPath = fileAddressToPath(
    new URL('../../source/packages/github-release-gate/github-release-gate.entry-point.ts', import.meta.url)
);

suite('release gate workflow validation', function () {
    for (
        const scenario of [ {
            name: 'missing workflow even when the runs endpoint returns an empty list',
            body: {
                message: 'Not Found'
            },
            status: 404,
            error:
                'GitHub API request failed (404) for /repos/enormora/packtory/actions/workflows/continuous-integration.yml'
        }, {
            name: 'renamed workflow',
            body: {
                path: '.github/workflows/renamed.yml',
                state: 'active'
            },
            status: 200,
            error:
                'Invalid CI workflow continuous-integration.yml: expected active .github/workflows/continuous-integration.yml, got active .github/workflows/renamed.yml'
        }, {
            name: 'disabled workflow',
            body: {
                path: '.github/workflows/continuous-integration.yml',
                state: 'disabled_manually'
            },
            status: 200,
            error:
                'Invalid CI workflow continuous-integration.yml: expected active .github/workflows/continuous-integration.yml, got disabled_manually .github/workflows/continuous-integration.yml'
        }, {
            name: 'deleted workflow whose runs endpoint returns an empty list',
            body: {
                path: '.github/workflows/continuous-integration.yml',
                state: 'deleted'
            },
            status: 200,
            error:
                'Invalid CI workflow continuous-integration.yml: expected active .github/workflows/continuous-integration.yml, got deleted .github/workflows/continuous-integration.yml'
        } ]
    ) {
        test(`CLI exits with failure for a ${scenario.name}`, async function () {
            const head = await readTestCheckoutHead();
            const routes = {
                ...createReleaseGateRoutes(head),
                [continuousIntegrationWorkflowPath]: {
                    body: scenario.body,
                    status: scenario.status
                },
                [getContinuousIntegrationRunsPath(head)]: {
                    body: {
                        workflow_runs: []
                    }
                }
            };
            await withGitHubApplicationProgrammingInterfaceServer(
                routes,
                async function (applicationProgrammingInterfaceBaseAddress) {
                    const result = await runEntryPointScript(
                        entryPointPath,
                        createBaseEnvironment({
                            GITHUB_API_BASE_URL: applicationProgrammingInterfaceBaseAddress
                        })
                    );
                    assert.strictEqual(result.exitCode, 1);
                    assert.ok(result.output.includes(scenario.error));
                    assert.doesNotMatch(result.output, /should_publish=/u);
                }
            );
        });
    }
    for (
        const scenario of [ {
            name: 'no CI runs yet',
            runs: [],
            reason: 'ci_not_green'
        }, {
            name: 'CI still running',
            runs: [ {
                conclusion: null,
                event: 'push',
                status: 'in_progress'
            } ],
            reason: 'ci_in_progress'
        } ]
    ) {
        test(`CLI defers successfully with an active workflow and ${scenario.name}`, async function () {
            const head = await readTestCheckoutHead();
            await withGitHubApplicationProgrammingInterfaceServer({
                ...createReleaseGateRoutes(head),
                [getContinuousIntegrationRunsPath(head)]: {
                    body: {
                        workflow_runs: scenario.runs.map(function (run) {
                            return { ...run, head_sha: head };
                        })
                    }
                }
            }, async function (applicationProgrammingInterfaceBaseAddress) {
                const result = await runEntryPointScript(
                    entryPointPath,
                    createBaseEnvironment({
                        GITHUB_API_BASE_URL: applicationProgrammingInterfaceBaseAddress
                    })
                );
                assert.strictEqual(result.exitCode, 0);
                assert.match(result.output, /should_publish=false/u);
                assert.ok(result.output.includes(`reason=${scenario.reason}\n`));
            });
        });
    }
});
