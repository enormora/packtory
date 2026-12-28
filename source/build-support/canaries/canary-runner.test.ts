import assert from 'node:assert';
import { suite, test } from 'mocha';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import { createFakeFileManager, type FakeFileManager } from '../../test-libraries/fake-file-manager.ts';
import { rejectWithNonError } from '../../test-libraries/non-error-failures.ts';
import { runSelectedCanary, type CanaryRunnerDependencies } from './canary-runner.ts';

type CommandCall = {
    readonly command: string;
    readonly cwd: string;
};
function commandIndex(commandCalls: readonly CommandCall[], cwd: string, command: string): number {
    return commandCalls.findIndex(function (call) {
        return call.cwd === cwd && call.command === command;
    });
}
function assertTagsFetchedBeforeReference(commandCalls: readonly CommandCall[]): void {
    const folderPath = '/workspace/packtory-canary-sample-baseline-clone';
    const fetchIndex = commandIndex(commandCalls, folderPath, 'git fetch --tags --force');
    const referenceIndex = commandIndex(commandCalls, folderPath, 'git rev-parse HEAD');
    assert.ok(fetchIndex >= 0);
    assert.ok(referenceIndex >= 0);
    assert.ok(fetchIndex < referenceIndex);
}

type CanaryCommand = { readonly buildCommand: string; } | { readonly publishCommand: string; };

function manifestContent(
    canaryCommand: CanaryCommand,
    verificationCommands: readonly string[],
    candidatePackageCommand: string | null
): string {
    return JSON.stringify([
        {
            candidatePackageCommand,
            failureMode: 'non-blocking',
            installCommand: 'npm clean-install --ignore-scripts',
            name: 'sample',
            packBudgetMilliseconds: 1000,
            ...canaryCommand,
            verificationCommands,
            reference: 'main',
            repository: 'https://github.com/enormora/sample.git'
        }
    ]);
}
function cloneMode(cwd: string): 'baseline' | 'candidate' {
    return cwd.includes('baseline') ? 'baseline' : 'candidate';
}
function createRunnerDependencies(
    canaryCommand: CanaryCommand,
    failingModes: ReadonlySet<'baseline' | 'candidate'>,
    verificationCommands: readonly string[]
): CanaryRunnerDependencies & {
    readonly commandCalls: readonly CommandCall[];
    readonly fileManager: FakeFileManager;
    readonly removedFolders: readonly string[];
} {
    const commandCalls: CommandCall[] = [];
    const removedFolders: string[] = [];
    const fileManager = createFakeFileManager({
        simulatedReadFileResponses: [ { value: manifestContent(canaryCommand, verificationCommands, null) } ]
    });
    const [ canaryBuildCommand ] = Object.values<string>(canaryCommand);
    return {
        async inspectPackages() {
            return { packages: [] };
        },
        commandCalls,
        async createTemporaryFolder(prefix) {
            return `/workspace/${prefix}clone`;
        },
        fileManager,
        now() {
            return 0;
        },
        recordPackDuration() {
            return undefined;
        },
        async removeFolder(folderPath) {
            removedFolders.push(folderPath);
        },
        removedFolders,
        repositoryFolder: '/repo',
        async runCommand(command, cwd) {
            commandCalls.push({
                command,
                cwd
            });
            if (command === 'git rev-parse HEAD') {
                return {
                    standardError: '',
                    standardOutput: `${cloneMode(cwd)}-ref\n`
                };
            }
            if (command === canaryBuildCommand && failingModes.has(cloneMode(cwd))) {
                throw new Error(`${cloneMode(cwd)} failed`);
            }
            return {
                standardError: '',
                standardOutput: ''
            };
        }
    };
}

suite('canary-runner', function () {
    suite('shared checkout preparation', function () {
        test('reports a shared install failure as baseline rot', async function () {
            const dependencies = createRunnerDependencies({ buildCommand: 'compile' }, new Set(), []);
            const result = await runSelectedCanary('canaries.json', 'sample', {
                ...dependencies,
                async runCommand(command, cwd) {
                    if (command === 'npm clean-install --ignore-scripts') {
                        throw new Error('inconsistent lockfile');
                    }
                    return await dependencies.runCommand(command, cwd);
                }
            });

            assert.deepStrictEqual(result.issues, [ {
                kind: 'baseline-rot',
                message: [
                    'Shared downstream install failed while running "npm clean-install --ignore-scripts":',
                    'inconsistent lockfile'
                ]
                    .join('\n')
            } ]);
        });

        test('reports a shared build failure once and skips both packaging runs', async function () {
            const dependencies = createRunnerDependencies({ buildCommand: 'compile' }, new Set([ 'baseline' ]), []);
            const result = await runSelectedCanary('canaries.json', 'sample', dependencies);

            assert.deepStrictEqual(result.issues, [ {
                kind: 'baseline-rot',
                message: 'Shared downstream build failed while running "compile":\nbaseline failed'
            } ]);
            assert.deepStrictEqual(dependencies.removedFolders, [ '/workspace/packtory-canary-sample-baseline-clone' ]);
            assert.strictEqual(
                dependencies.commandCalls.some(function ({ command }) {
                    return command.startsWith('packtory pack --all ');
                }),
                false
            );
        });
    });

    suite('verification commands', function () {
        const candidateFolder = '/workspace/packtory-canary-sample-candidate-clone';
        const smokeCommand = 'verify packed candidate';
        for (const smokeFails of [ false, true ]) {
            const outcome = smokeFails ? 'fails' : 'passes';
            test(`candidate smoke test ${outcome} with a broken baseline`, async function () {
                const dependencies = createRunnerDependencies({ buildCommand: 'compile' }, new Set(), []);
                const run = runSelectedCanary('canaries.json', 'sample', {
                    ...dependencies,
                    fileManager: {
                        ...dependencies.fileManager,
                        async readFile() {
                            return manifestContent({ buildCommand: 'compile' }, [], smokeCommand);
                        }
                    },
                    async runCommand(command, cwd) {
                        const result = await dependencies.runCommand(command, cwd);
                        if (command.startsWith('packtory pack --all ') && cloneMode(cwd) === 'baseline') {
                            throw new Error('baseline cannot pack');
                        }
                        if (command === smokeCommand && smokeFails) {
                            throw new Error('candidate is broken');
                        }
                        return result;
                    }
                });

                if (smokeFails) {
                    await assert.rejects(run, /candidate is broken/u);
                } else {
                    const result = await run;
                    assert.deepStrictEqual(
                        result.issues.map(function ({ kind }) {
                            return kind;
                        }),
                        [ 'baseline-rot', 'warning' ]
                    );
                }

                const smokeIndex = commandIndex(
                    dependencies.commandCalls,
                    `${candidateFolder}/packtory-canary-packages`,
                    smokeCommand
                );
                const packIndex = dependencies.commandCalls.findIndex(function ({ command, cwd }) {
                    return cwd === candidateFolder && command.startsWith('packtory pack --all ');
                });
                assert.notStrictEqual(packIndex, -1);
                assert.ok(smokeIndex > packIndex);
            });
        }

        test('packs a verified variant while the other variant is still verifying', async function () {
            const dependencies = createRunnerDependencies({ buildCommand: 'compile' }, new Set(), [
                'verify-first',
                'verify-second'
            ]);
            const baselinePackStarted = Promise.withResolvers<undefined>();

            await runSelectedCanary('canaries.json', 'sample', {
                ...dependencies,
                async runCommand(command, cwd) {
                    const mode = cloneMode(cwd);
                    const result = await dependencies.runCommand(command, cwd);
                    if (command === 'verify-first' && mode === 'candidate') {
                        await baselinePackStarted.promise;
                    }
                    if (mode === 'baseline' && command.startsWith('packtory pack --all ')) {
                        baselinePackStarted.resolve(undefined);
                    }
                    return result;
                }
            });

            const phases = dependencies
                .commandCalls
                .filter(function isPackagingStep({ command }) {
                    return command === 'compile' || command.startsWith('verify-') ||
                        command.startsWith('packtory pack --all ');
                })
                .map(function ({ command, cwd }) {
                    const phase = command.startsWith('packtory pack --all ') ? 'pack' : command;
                    return `${cloneMode(cwd)} ${phase}`;
                });
            assert.deepStrictEqual(phases, [
                'baseline compile',
                'baseline verify-first',
                'candidate verify-first',
                'baseline verify-second',
                'baseline pack',
                'candidate verify-second',
                'candidate pack'
            ]);
        });

        for (const failedMode of [ 'baseline', 'candidate' ] as const) {
            test(`reports verification failures in the ${failedMode} clone`, async function () {
                const dependencies = createRunnerDependencies({ publishCommand: 'compile' }, new Set(), [ 'verify' ]);
                const result = await runSelectedCanary('canaries.json', 'sample', {
                    ...dependencies,
                    async runCommand(command, cwd) {
                        if (command === 'verify' && cloneMode(cwd) === failedMode) {
                            throw new Error('verification failed');
                        }
                        return dependencies.runCommand(command, cwd);
                    }
                });
                const issue = result.issues.find(function reportsVerificationFailure(candidate) {
                    return candidate.message.includes('verification failed');
                });

                assertDefined(issue);
                assert.strictEqual(issue.kind, failedMode === 'baseline' ? 'baseline-rot' : 'regression');
            });
        }
    });

    test('runSelectedCanary reports source failures as regressions', async function () {
        const dependencies = createRunnerDependencies(
            { publishCommand: 'npx just publish-dry-run' },
            new Set([ 'candidate' ]),
            []
        );

        const result = await runSelectedCanary('canaries.json', 'sample', dependencies);
        assert.deepStrictEqual(result, {
            baselineResolvedReference: 'baseline-ref',
            candidateResolvedReference: 'baseline-ref',
            issues: [ {
                kind: 'regression',
                message: [
                    'source run failed while running "npx just publish-dry-run" after the npm baseline passed:',
                    'candidate failed'
                ]
                    .join('\n')
            } ],
            name: 'sample'
        });
        assert.strictEqual(
            dependencies.commandCalls.some(function (call) {
                return call.command.startsWith('packtory pack --all');
            }),
            true
        );
        assertTagsFetchedBeforeReference(dependencies.commandCalls);
        assert.deepStrictEqual(
            dependencies
                .commandCalls
                .filter(function ({ command }) {
                    return command === 'npm clean-install --ignore-scripts';
                })
                .map(function ({ cwd }) {
                    return cwd;
                })
                .toSorted(function (left, right) {
                    return left.localeCompare(right);
                }),
            [ '/workspace/packtory-canary-sample-baseline-clone', '/workspace/packtory-canary-sample-candidate-clone' ]
        );
        assert.deepStrictEqual(
            dependencies.removedFolders.toSorted(function (left, right) {
                return left.localeCompare(right);
            }),
            [ '/workspace/packtory-canary-sample-baseline-clone', '/workspace/packtory-canary-sample-candidate-clone' ]
        );
        assert.deepStrictEqual(
            dependencies.commandCalls.filter(function (call) {
                return call.command.startsWith('npm install ');
            }),
            []
        );
        assert.strictEqual(
            dependencies.fileManager.getAllWriteFileCalls().some(function (call) {
                const executable = '/workspace/packtory-canary-sample-baseline-clone/node_modules/.bin/packtory';
                return call.filePath === executable && call.content.includes('/repo/node_modules/.bin/packtory');
            }),
            true
        );
        assert.strictEqual(
            dependencies.fileManager.getAllWriteFileCalls().some(function (call) {
                const executable = '/workspace/packtory-canary-sample-candidate-clone/node_modules/.bin/packtory';
                return call.filePath === executable && call.content.includes('command-line-interface.entry-point.ts');
            }),
            true
        );
    });

    test('cleans up both clones when the pinned baseline CLI is missing', async function () {
        const dependencies = createRunnerDependencies({ publishCommand: 'publish-dry-run' }, new Set(), []);
        await assert.rejects(async function () {
            await runSelectedCanary('canaries.json', 'sample', {
                ...dependencies,
                fileManager: {
                    ...dependencies.fileManager,
                    async checkReadability(filePath) {
                        if (filePath === '/repo/node_modules/.bin/packtory') {
                            return { isReadable: false };
                        }
                        return dependencies.fileManager.checkReadability(filePath);
                    }
                }
            });
        }, /Installed baseline CLI is missing/u);
        assert.deepStrictEqual(
            dependencies.removedFolders.toSorted(function (left, right) {
                return left.localeCompare(right);
            }),
            [ '/workspace/packtory-canary-sample-baseline-clone', '/workspace/packtory-canary-sample-candidate-clone' ]
        );
    });

    test('runSelectedCanary reports shared downstream failures as baseline rot', async function () {
        const dependencies = createRunnerDependencies(
            { publishCommand: 'npx just publish-dry-run' },
            new Set([ 'baseline', 'candidate' ]),
            []
        );

        const result = await runSelectedCanary('canaries.json', 'sample', dependencies);
        assert.deepStrictEqual(result.issues, [ {
            kind: 'baseline-rot',
            message: [ 'npm baseline failed while running "npx just publish-dry-run":', 'baseline failed' ].join('\n')
        }, {
            kind: 'baseline-rot',
            message: [ 'source run also failed while running "npx just publish-dry-run":', 'candidate failed' ].join(
                '\n'
            )
        } ]);
    });

    test('runSelectedCanary reports a broken npm baseline without hiding source success', async function () {
        const dependencies = createRunnerDependencies(
            { publishCommand: 'npx just publish-dry-run' },
            new Set([ 'baseline' ]),
            []
        );

        const result = await runSelectedCanary('canaries.json', 'sample', dependencies);
        assert.deepStrictEqual(result.issues, [ {
            kind: 'baseline-rot',
            message: [ 'npm baseline failed while running "npx just publish-dry-run":', 'baseline failed' ].join('\n')
        }, {
            kind: 'warning',
            message: 'source run passed while the npm baseline failed'
        } ]);
    });

    test('reports non-Error failures from downstream commands', async function () {
        const dependencies = createRunnerDependencies({ publishCommand: 'publish-dry-run' }, new Set(), []);
        const result = await runSelectedCanary('canaries.json', 'sample', {
            ...dependencies,
            async runCommand(command, cwd) {
                if (command === 'publish-dry-run') {
                    return rejectWithNonError('downstream failed');
                }
                return dependencies.runCommand(command, cwd);
            }
        });
        assert.deepStrictEqual(
            result.issues.map(function (issue) {
                return issue.message;
            }),
            [
                'npm baseline failed while running "publish-dry-run":\ndownstream failed',
                'source run also failed while running "publish-dry-run":\ndownstream failed'
            ]
        );
    });

    test('overlaps both pack commands and records the candidate pack duration', async function () {
        const dependencies = createRunnerDependencies({ publishCommand: 'compile' }, new Set(), []);
        const durations: number[] = [];
        const baselinePackStarted = Promise.withResolvers<undefined>();
        const candidateInspection = Promise.withResolvers<undefined>();
        let time = 0;
        const result = await runSelectedCanary('canaries.json', 'sample', {
            ...dependencies,
            async inspectPackages(output) {
                if (cloneMode(output.nodeModulesFolder) === 'candidate') {
                    candidateInspection.resolve(undefined);
                    throw new Error('candidate inspection failed');
                }
                return await dependencies.inspectPackages(output);
            },
            now() {
                return time;
            },
            recordPackDuration(mode, duration) {
                if (mode === 'candidate') {
                    durations.push(duration);
                }
            },
            async runCommand(command, cwd) {
                if (command.startsWith('packtory pack --all ')) {
                    if (cloneMode(cwd) === 'baseline') {
                        baselinePackStarted.resolve(undefined);
                        await candidateInspection.promise;
                    } else {
                        await baselinePackStarted.promise;
                    }
                    time += 125;
                }
                return dependencies.runCommand(command, cwd);
            }
        });

        assert.deepStrictEqual(durations, [ 125 ]);
        assert.match(result.issues[0]?.message ?? '', /candidate inspection failed/u);
    });

    test('does not record a duration when candidate packing times out', async function () {
        const dependencies = createRunnerDependencies({ publishCommand: 'compile' }, new Set(), []);
        const measuredModes: string[] = [];
        const result = await runSelectedCanary('canaries.json', 'sample', {
            ...dependencies,
            recordPackDuration(mode) {
                measuredModes.push(mode);
            },
            async runCommand(command, cwd) {
                if (command.startsWith('packtory pack --all ') && cloneMode(cwd) === 'candidate') {
                    throw new Error('Pack command timed out');
                }
                return dependencies.runCommand(command, cwd);
            }
        });

        assert.deepStrictEqual(measuredModes, [ 'baseline' ]);
        assert.match(result.issues[0]?.message ?? '', /Pack command timed out/u);
    });

    test('compares successful baseline and source package surfaces', async function () {
        const dependencies = createRunnerDependencies({ publishCommand: 'pack' }, new Set(), []);
        const result = await runSelectedCanary('canaries.json', 'sample', dependencies);
        assert.deepStrictEqual(result, {
            name: 'sample',
            baselineResolvedReference: 'baseline-ref',
            candidateResolvedReference: 'baseline-ref',
            issues: []
        });
    });
});
