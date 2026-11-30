import assert from 'node:assert';
import { suite, test } from 'mocha';
import { fake, type SinonSpy } from 'sinon';
import { Result } from 'true-myth';
import { noPublication } from '../bundle-emitter/publication-outcome.ts';
import type { PackageDependencyPlan } from '../configuration/package-graph-builder.ts';
import {
    validateConfigurationWithoutRegistry,
    type ValidConfigurationWithoutRegistryResult
} from '../configuration/validation.ts';
import { rejectWithNonError } from '../test-libraries/non-error-failures.ts';
import type { ResolvedBundleDependencies } from './options/bundle-dependency-resolution.ts';
import { createScheduler, type Scheduler as SchedulerType } from './scheduler.ts';

type EmitCallArguments = readonly [string, unknown];
type SchedulerEmit = SinonSpy<EmitCallArguments, void>;
type PackageNameResult = { readonly packageName: string; };
type SchedulerFixture = {
    readonly scheduler: SchedulerType;
    readonly emit: SchedulerEmit;
};
type ExecutionSnapshot = {
    readonly dependencies: ResolvedBundleDependencies<string>;
    readonly packageName: string;
};
type CreateOptionsContext = {
    readonly completedDependencies: ResolvedBundleDependencies<string>;
    readonly configuration: ValidConfigurationWithoutRegistryResult;
    readonly packagePlan: PackageDependencyPlan;
};
type PackageExecutionSnapshots = {
    readonly snapshots: readonly ExecutionSnapshot[];
    readonly configurations: readonly unknown[];
    readonly createOptions: SinonSpy;
    readonly execute: SinonSpy;
};
type SelectStringResultInput = {
    readonly result: string;
};
type SelectPackageNameResultInput = {
    readonly result: PackageNameResult;
};

function createValidatedConfiguration(
    packages: readonly Record<string, unknown>[]
): ValidConfigurationWithoutRegistryResult {
    const result = validateConfigurationWithoutRegistry({
        commonPackageSettings: {
            sourcesFolder: '/source',
            mainPackageManifest: { type: 'module' },
            publishSettings: { access: 'public' }
        },
        packages
    });

    if (result.isErr) {
        throw new Error(result.error.join('\n'));
    }

    return result.value;
}

function createTestScheduler(): SchedulerFixture {
    const emit = fake<EmitCallArguments, undefined>();
    return {
        scheduler: createScheduler({
            progressBroadcastProvider: {
                emit(eventName, payload) {
                    emit(eventName, payload);
                },
                hasSubscribers() {
                    return false;
                }
            }
        }),
        emit
    };
}

function getEmitCallArguments(emit: SchedulerEmit): readonly EmitCallArguments[] {
    return emit.getCalls().map(function (call) {
        return call.args;
    });
}

function createPackageExecutionSnapshots(): PackageExecutionSnapshots {
    const snapshots: ExecutionSnapshot[] = [];
    const configurations: unknown[] = [];
    const createOptions = fake(
        function (context: CreateOptionsContext) {
            snapshots.push({
                packageName: context.packagePlan.packageConfiguration.name,
                dependencies: context.completedDependencies
            });
            configurations.push(context.configuration);
            return { packageName: context.packagePlan.packageConfiguration.name };
        }
    );
    const execute = fake(async function (context: PackageNameResult) {
        return `${context.packageName}-result`;
    });

    return { snapshots, configurations, createOptions, execute };
}

suite('scheduler', function () {
    test('linking receives direct dependency groups and emits requested events', async function () {
        const { scheduler, emit } = createTestScheduler();
        const configuration = createValidatedConfiguration([
            { name: 'dependency', roots: { main: { javaScript: 'dependency.js' } } },
            { name: 'package-a', roots: { main: { javaScript: 'entry.js' } }, bundleDependencies: [ 'dependency' ] }
        ]);
        const { snapshots, configurations, createOptions, execute } = createPackageExecutionSnapshots();
        const result = await scheduler.runForEachScheduledPackage({
            mode: 'dependent',
            dependencyScope: 'direct',
            emitScheduledEvents: true,
            configuration,
            createOptions,
            execute,
            selectNext(input: SelectStringResultInput) {
                return input.result;
            }
        });

        assert.deepStrictEqual(result, Result.ok([ [ 'dependency-result' ], [ 'package-a-result' ] ]));
        assert.deepStrictEqual(snapshots, [
            {
                packageName: 'dependency',
                dependencies: { bundleDependencies: [], bundlePeerDependencies: [] }
            },
            {
                packageName: 'package-a',
                dependencies: { bundleDependencies: [ 'dependency-result' ], bundlePeerDependencies: [] }
            }
        ]);
        assert.deepStrictEqual(configurations, [ configuration, configuration ]);
        assert.deepStrictEqual(getEmitCallArguments(emit), [
            [ 'scheduled', { packageName: 'dependency' } ],
            [ 'scheduled', { packageName: 'package-a' } ]
        ]);
    });

    test('runForEachScheduledPackage() reports independent package completion without scheduling events', async function () {
        const { scheduler, emit } = createTestScheduler();

        const result = await scheduler.runForEachScheduledPackage({
            mode: 'independent',
            packageGenerations: [ [ 'package-a' ] ],
            packageName(packageName: string) {
                return packageName;
            },
            async execute(packageName) {
                return { packageName };
            },
            createProgressEvent(input) {
                return {
                    version: '1.0.0',
                    status: input.result.packageName === 'package-a' ? 'initial-version' : 'new-version',
                    publication: noPublication
                };
            }
        });

        assert.deepStrictEqual(result, Result.ok([ [ { packageName: 'package-a' } ] ]));
        assert.deepStrictEqual(getEmitCallArguments(emit), [
            [
                'done',
                { packageName: 'package-a', version: '1.0.0', status: 'initial-version', publication: noPublication }
            ]
        ]);
    });

    test('runForEachScheduledPackage() returns succeeded results from previous and current generations when a package fails', async function () {
        const { scheduler, emit } = createTestScheduler();
        const execute = fake(async function (context: PackageNameResult) {
            if (context.packageName === 'package-b') {
                throw new Error('package-b failed');
            }

            return `${context.packageName}-result`;
        });

        const configuration = createValidatedConfiguration([
            { name: 'root', roots: { main: { javaScript: 'root.js' } } },
            { name: 'package-a', roots: { main: { javaScript: 'package-a.js' } }, bundleDependencies: [ 'root' ] },
            { name: 'package-b', roots: { main: { javaScript: 'package-b.js' } }, bundleDependencies: [ 'root' ] }
        ]);
        const result = await scheduler.runForEachScheduledPackage({
            mode: 'dependent',
            dependencyScope: 'closure',
            emitScheduledEvents: true,
            configuration,
            packageGenerations: configuration.dependencyTopology.generations,
            createOptions(context) {
                return { packageName: context.packagePlan.packageConfiguration.name };
            },
            execute,
            selectNext(input) {
                return input.result;
            },
            createProgressEvent(input) {
                return {
                    version: input.result,
                    status: 'new-version',
                    publication: noPublication
                };
            }
        });

        assert.deepStrictEqual(
            result,
            Result.err({
                skipped: [],
                succeededGenerations: [ [ 'root-result' ], [ 'package-a-result' ] ],
                failures: [ new Error('package-b failed') ]
            })
        );
        const emitCalls = getEmitCallArguments(emit);
        assert.deepStrictEqual(emitCalls.slice(0, 4), [
            [ 'scheduled', { packageName: 'root' } ],
            [ 'scheduled', { packageName: 'package-a' } ],
            [ 'scheduled', { packageName: 'package-b' } ],
            [
                'done',
                { packageName: 'root', version: 'root-result', status: 'new-version', publication: noPublication }
            ]
        ]);
        assert.deepStrictEqual(
            emitCalls.slice(4).toSorted(function ([ leftEvent ], [ rightEvent ]) {
                return leftEvent.localeCompare(rightEvent);
            }),
            [
                [
                    'done',
                    {
                        packageName: 'package-a',
                        version: 'package-a-result',
                        status: 'new-version',
                        publication: noPublication
                    }
                ],
                [ 'error', { packageName: 'package-b', error: new Error('package-b failed') } ]
            ]
        );
    });

    test('runForEachScheduledPackage() reports every later generation as skipped after a failure', async function () {
        const { scheduler, emit } = createTestScheduler();
        const executed: string[] = [];
        const configuration = createValidatedConfiguration([
            { name: 'root', roots: { main: { javaScript: 'root.js' } } },
            { name: 'failed', roots: { main: { javaScript: 'failed.js' } }, bundleDependencies: [ 'root' ] },
            { name: 'healthy', roots: { main: { javaScript: 'healthy.js' } }, bundleDependencies: [ 'root' ] },
            {
                name: 'independent',
                roots: { main: { javaScript: 'independent.js' } },
                bundleDependencies: [ 'healthy' ]
            },
            { name: 'dependent', roots: { main: { javaScript: 'dependent.js' } }, bundleDependencies: [ 'failed' ] },
            {
                name: 'transitive',
                roots: { main: { javaScript: 'transitive.js' } },
                bundleDependencies: [ 'dependent' ]
            }
        ]);
        const failure = new Error('publication failed');

        const result = await scheduler.runForEachScheduledPackage({
            mode: 'dependent',
            dependencyScope: 'closure',
            configuration,
            packageGenerations: configuration.dependencyTopology.generations,
            createOptions(context) {
                return context.packagePlan.packageConfiguration.name;
            },
            async execute(packageName) {
                executed.push(packageName);
                if (packageName === 'failed') {
                    throw failure;
                }
                return packageName;
            },
            selectNext(input) {
                return input.result;
            },
            createProgressEvent() {
                return { version: '1.0.0', status: 'new-version', publication: noPublication };
            },
            emitScheduledEvents: false
        });

        const skipped = [ 'independent', 'dependent', 'transitive' ].map(function (packageName) {
            return { packageName, reason: 'An earlier dependency generation failed' };
        });
        assert.deepStrictEqual(executed, [ 'root', 'failed', 'healthy' ]);
        assert.deepStrictEqual(
            result,
            Result.err({
                succeededGenerations: [ [ 'root' ], [ 'healthy' ] ],
                failures: [ failure ],
                skipped
            })
        );
        assert.deepStrictEqual(
            getEmitCallArguments(emit).toSorted(function ([ left ], [ right ]) {
                return left.localeCompare(right);
            }),
            [
                [ 'done', {
                    packageName: 'root',
                    version: '1.0.0',
                    status: 'new-version',
                    publication: noPublication
                } ],
                [ 'done', {
                    packageName: 'healthy',
                    version: '1.0.0',
                    status: 'new-version',
                    publication: noPublication
                } ],
                [ 'error', { packageName: 'failed', error: failure } ],
                ...skipped.map(function (entry) {
                    return [ 'skipped', entry ];
                })
            ]
        );
    });

    test('runForEachScheduledPackage() converts non-Error throws into an unknown error event', async function () {
        const { scheduler, emit } = createTestScheduler();

        const configuration = createValidatedConfiguration([ {
            name: 'package-a',
            roots: { main: { javaScript: 'entry.js' } }
        } ]);
        const result = await scheduler.runForEachScheduledPackage({
            mode: 'dependent',
            dependencyScope: 'closure',
            emitScheduledEvents: true,
            configuration,
            packageGenerations: configuration.dependencyTopology.generations,
            createOptions(context) {
                return context.packagePlan.packageConfiguration.name;
            },
            async execute() {
                return rejectWithNonError('not-an-error');
            },
            selectNext(input: SelectPackageNameResultInput) {
                return input.result;
            }
        });

        assert.strictEqual(result.isErr, true);
        assert.deepStrictEqual(getEmitCallArguments(emit), [
            [ 'scheduled', { packageName: 'package-a' } ],
            [ 'error', { packageName: 'package-a', error: new Error('Unknown error') } ]
        ]);
    });
});
