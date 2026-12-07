import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    findWorkflowRunIdentifierInRuns,
    observedWorkflowRunIdentifiers,
    selectReleaseWorkflow,
    workflowMatchesIdentifier,
    type ReleaseWorkflow
} from './release-pull-request-workflow-runs.ts';

const workflow: ReleaseWorkflow = {
    identifier: 101,
    name: 'Continuous Integration',
    path: '.github/workflows/continuous-integration.yml'
};

function assertWorkflowIdentifierMatches(): void {
    assert.strictEqual(workflowMatchesIdentifier(workflow, '101'), true);
    assert.strictEqual(workflowMatchesIdentifier(workflow, 'Continuous Integration'), true);
    assert.strictEqual(workflowMatchesIdentifier(workflow, '.github/workflows/continuous-integration.yml'), true);
    assert.strictEqual(workflowMatchesIdentifier(workflow, 'continuous-integration.yml'), true);
    assert.strictEqual(workflowMatchesIdentifier(workflow, 'other.yml'), false);
}

suite('release-pull-request-workflow-runs', function () {
    suite('workflow selection', function () {
        test('matches workflows by id, name, path, and basename', function () {
            assertWorkflowIdentifierMatches();
        });

        test('selects exactly one release workflow', function () {
            assert.deepStrictEqual(selectReleaseWorkflow('continuous-integration.yml', [ workflow ]), workflow);
        });

        test('fails when no release workflow matches the identifier', function () {
            assert.throws(function () {
                selectReleaseWorkflow('missing.yml', []);
            }, /GitHub Actions workflow "missing\.yml" was not found/u);
        });

        test('fails when multiple release workflows match the identifier', function () {
            assert.throws(function () {
                selectReleaseWorkflow('continuous-integration.yml', [
                    { identifier: 101, name: 'CI', path: '.github/workflows/continuous-integration.yml' },
                    { identifier: 102, name: 'CI copy', path: '.github/workflows/continuous-integration.yml' }
                ]);
            }, /GitHub Actions workflow "continuous-integration\.yml" matched multiple workflows/u);
        });
    });

    suite('workflow run lookup', function () {
        test('matches bigint workflow IDs and ignores run IDs that cannot be represented exactly', function () {
            const runs = [
                { id: 7n, event: 'workflow_dispatch', head_sha: 'release-head', workflow_id: 101n },
                { id: 8n, event: 'workflow_dispatch', head_sha: 'release-head', workflow_id: 102n },
                { id: 9_007_199_254_740_992n, event: 'workflow_dispatch', head_sha: 'release-head', workflow_id: 101n },
                {
                    id: Number.MAX_SAFE_INTEGER + 2,
                    event: 'workflow_dispatch',
                    head_sha: 'release-head',
                    workflow_id: 101n
                }
            ];
            assert.strictEqual(findWorkflowRunIdentifierInRuns(runs, workflow, 'release-head'), 7);
            assert.deepStrictEqual(observedWorkflowRunIdentifiers(runs), [ 7, 8 ]);
        });

        test('finds matching workflow dispatch runs by workflow identity and head SHA', function () {
            assert.strictEqual(
                findWorkflowRunIdentifierInRuns(
                    [
                        {
                            database_id: 1,
                            event: 'workflow_dispatch',
                            head_sha: 'other-head',
                            workflow_id: 101
                        },
                        {
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            id: 2,
                            name: 'Continuous Integration',
                            path: 'enormora/packtory/.github/workflows/continuous-integration.yml',
                            workflow_id: 101
                        }
                    ],
                    workflow,
                    'release-head'
                ),
                2
            );
        });

        test('ignores matching workflow runs from other events', function () {
            assert.strictEqual(
                findWorkflowRunIdentifierInRuns(
                    [
                        {
                            database_id: 1,
                            event: 'pull_request',
                            head_sha: 'release-head',
                            name: 'Continuous Integration',
                            path: 'enormora/packtory/.github/workflows/continuous-integration.yml',
                            workflow_id: 101
                        }
                    ],
                    workflow,
                    'release-head'
                ),
                undefined
            );
        });

        test('accepts workflow dispatch runs with null or exact workflow paths', function () {
            assert.strictEqual(
                findWorkflowRunIdentifierInRuns(
                    [
                        {
                            database_id: 30,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            name: 'Continuous Integration',
                            path: null,
                            workflow_id: 101
                        },
                        {
                            database_id: 31,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            name: 'Continuous Integration',
                            path: '.github/workflows/continuous-integration.yml',
                            workflow_id: 101
                        }
                    ],
                    workflow,
                    'release-head'
                ),
                31
            );
        });

        test('ignores newer workflow dispatch runs with mismatched workflow identity fields', function () {
            assert.strictEqual(
                findWorkflowRunIdentifierInRuns(
                    [
                        {
                            database_id: 20,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            name: 'Continuous Integration',
                            path: 'enormora/packtory/.github/workflows/continuous-integration.yml',
                            workflow_id: 101
                        },
                        {
                            database_id: 23,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            name: 'Continuous Integration',
                            path: 'enormora/packtory/.github/workflows/continuous-integration.yml',
                            workflow_id: 102
                        },
                        {
                            database_id: 22,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            name: 'Continuous Integration',
                            path: 'enormora/packtory/.github/workflows/other.yml',
                            workflow_id: 101
                        },
                        {
                            database_id: 21,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            name: 'Other CI',
                            path: 'enormora/packtory/.github/workflows/continuous-integration.yml',
                            workflow_id: 101
                        }
                    ],
                    workflow,
                    'release-head'
                ),
                20
            );
        });

        test('chooses the newest matching workflow dispatch run for a head SHA', function () {
            assert.strictEqual(
                findWorkflowRunIdentifierInRuns(
                    [
                        {
                            database_id: 10,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            workflow_id: 101
                        },
                        {
                            database_id: 12,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            workflow_id: 101
                        }
                    ],
                    workflow,
                    'release-head'
                ),
                12
            );
        });

        test('keeps the first matching workflow dispatch run when later matches are older or missing ids', function () {
            assert.strictEqual(
                findWorkflowRunIdentifierInRuns(
                    [
                        {
                            database_id: 12,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            workflow_id: 101
                        },
                        {
                            database_id: 10,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            workflow_id: 101
                        },
                        {
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            workflow_id: 101
                        }
                    ],
                    workflow,
                    'release-head'
                ),
                12
            );
        });

        test('replaces a matching workflow dispatch run without an id when a newer identified run appears', function () {
            assert.strictEqual(
                findWorkflowRunIdentifierInRuns(
                    [
                        {
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            workflow_id: 101
                        },
                        {
                            database_id: 12,
                            event: 'workflow_dispatch',
                            head_sha: 'release-head',
                            workflow_id: 101
                        }
                    ],
                    workflow,
                    'release-head'
                ),
                12
            );
        });

        test('collects defined workflow run ids', function () {
            assert.deepStrictEqual(
                observedWorkflowRunIdentifiers([
                    { id: 1, event: 'workflow_dispatch', head_sha: 'release-head' },
                    { event: 'workflow_dispatch', head_sha: 'release-head' },
                    { database_id: 2, event: 'workflow_dispatch', head_sha: 'release-head' },
                    { databaseId: 3, event: 'workflow_dispatch', head_sha: 'release-head' }
                ]),
                [ 1, 2, 3 ]
            );
        });
    });
});
