import assert from 'node:assert';
import { suite, test } from 'mocha';
import { bindFixtureRoots } from '../../test-libraries/bundle-fixtures.ts';
import type { PackageConfiguration } from '../../configuration/configuration.ts';
import type { ValidConfigurationWithoutRegistryResult } from '../../configuration/validation.ts';
import { createProgressBroadcaster } from '../../progress/progress-broadcaster.ts';
import { validConfigurationWithoutRegistryFixture } from '../../test-libraries/configuration-fixtures.ts';
import {
    captureSchedulerCalls,
    createIteratingScheduler as iteratingScheduler
} from '../../test-libraries/iterating-scheduler.ts';
import {
    failingDependencies,
    stubPackageProcessor,
    stubProgressBroadcaster
} from '../../test-libraries/orchestrator-stub-fixtures.ts';
import { resolvePackages, type LinkedPackage, type PackageResolutionDependencies } from './package-resolution-stage.ts';

type LinkedBundle = LinkedPackage['linkedBundle'];
type DeclarationPromotions = Parameters<
    PackageResolutionDependencies['packageProcessor']['resolveAndLinkWithPromotedDeclarationCompanions']
>[1];

type InputsResolvedPayload = {
    readonly packageName: string;
    readonly roots: Readonly<Record<string, string>>;
    readonly sourceFileCount: number;
    readonly siblingVersions: Readonly<Record<string, string>>;
};

type ResolutionInput = {
    readonly name: string;
};

function packageConfiguration(name: string): PackageConfiguration {
    return {
        name,
        roots: { main: { javaScript: `${name}/index.js` } },
        sourcesFolder: '/source',
        mainPackageManifest: { type: 'module' },
        publishSettings: { access: 'public' }
    };
}

function configurationWithPackage(): ValidConfigurationWithoutRegistryResult {
    return validConfigurationWithoutRegistryFixture({ packages: [ packageConfiguration('package-a') ] });
}

function linkedBundle(
    name: string,
    substitutedInputFilePathsByPackageName: ReadonlyMap<string, ReadonlySet<string>>
): LinkedBundle {
    return bindFixtureRoots({
        name,
        contents: [],
        roots: {
            main: {
                javaScript: {
                    content: '',
                    isExecutable: false,
                    inputFilePath: '/source/index.js',
                    targetFilePath: 'index.js'
                }
            }
        },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' },
        linkedBundleDependencies: new Map(),
        substitutedInputFilePathsByPackageName,
        sourceMapTransformsByTargetPath: new Map(),
        externalDependencies: new Map()
    });
}

suite('package-resolution-stage', function () {
    test('resolvePackages forwards scheduler failures unchanged to its caller', async function () {
        const result = await resolvePackages(failingDependencies('boom'), configurationWithPackage());

        assert.strictEqual(result.isErr, true);
    });

    test('resolvePackages emits inputsResolved with package name, roots, zero source files, and empty sibling versions when subscribed', async function () {
        const broadcaster = createProgressBroadcaster();
        const received: InputsResolvedPayload[] = [];
        broadcaster.consumer.on('inputsResolved', function (payload) {
            received.push({
                packageName: payload.packageName,
                roots: payload.roots,
                sourceFileCount: payload.sourceFileCount,
                siblingVersions: payload.siblingVersions
            });
        });

        await resolvePackages(
            {
                packageProcessor: stubPackageProcessor,
                scheduler: iteratingScheduler([ 'package-a' ]),
                progressBroadcaster: broadcaster
            },
            configurationWithPackage()
        );

        assert.deepStrictEqual(received, [
            {
                packageName: 'package-a',
                roots: { main: '/source/package-a/index.js' },
                sourceFileCount: 0,
                siblingVersions: {}
            }
        ]);
    });

    test('resolvePackages asks the scheduler to emit scheduled package events', async function () {
        const capture = captureSchedulerCalls();

        await resolvePackages(
            {
                packageProcessor: stubPackageProcessor,
                scheduler: iteratingScheduler([ 'package-a' ], capture),
                progressBroadcaster: stubProgressBroadcaster
            },
            configurationWithPackage()
        );

        assert.strictEqual(capture.emitScheduledEvents, true);
    });

    test('resolvePackages reruns with one ordered candidate list per substituted runtime path', async function () {
        const capture = captureSchedulerCalls();
        const promotionCalls: {
            readonly packageName: string;
            readonly promotions: DeclarationPromotions;
        }[] = [];
        let resolveAndLinkCallCount = 0;
        async function resolveAndLink(options: ResolutionInput): Promise<LinkedBundle> {
            resolveAndLinkCallCount += 1;
            const substitutions = options.name === 'package-a'
                ? new Map()
                : new Map([ [
                    'package-a',
                    new Set([
                        '/source/package-a/internal.js',
                        '/source/package-a/internal.d.ts',
                        '/source/package-a/feature.mjs'
                    ])
                ] ]);
            return linkedBundle(options.name, substitutions);
        }

        await resolvePackages(
            {
                packageProcessor: {
                    ...stubPackageProcessor,
                    resolveAndLink,
                    async resolveAndLinkWithPromotedDeclarationCompanions(options, promotions) {
                        promotionCalls.push({ packageName: options.name, promotions });
                        return linkedBundle(options.name, new Map());
                    }
                },
                scheduler: iteratingScheduler([ 'package-a', 'package-b', 'package-c' ], capture),
                progressBroadcaster: stubProgressBroadcaster
            },
            validConfigurationWithoutRegistryFixture({
                packages: [
                    packageConfiguration('package-a'),
                    packageConfiguration('package-b'),
                    packageConfiguration('package-c')
                ]
            })
        );

        assert.strictEqual(resolveAndLinkCallCount, 5);
        assert.deepStrictEqual(promotionCalls, [
            {
                packageName: 'package-a',
                promotions: [
                    [ '/source/package-a/internal.d.ts' ],
                    [ '/source/package-a/feature.d.mts', '/source/package-a/feature.d.ts' ]
                ]
            }
        ]);
        assert.strictEqual(capture.emitScheduledEvents, false);
    });

    test('resolvePackages does not rerun resolution for empty substitution records', async function () {
        let resolveAndLinkCallCount = 0;
        async function resolveAndLink(options: ResolutionInput): Promise<LinkedBundle> {
            resolveAndLinkCallCount += 1;
            const substitutions = new Map([ [ 'package-a', new Set<string>() ] ]);
            return linkedBundle(options.name, substitutions);
        }

        await resolvePackages(
            {
                packageProcessor: {
                    ...stubPackageProcessor,
                    resolveAndLink
                },
                scheduler: iteratingScheduler([ 'package-a' ]),
                progressBroadcaster: stubProgressBroadcaster
            },
            configurationWithPackage()
        );

        assert.strictEqual(resolveAndLinkCallCount, 1);
    });

    test('resolvePackages emits resolveAndLink package failures to subscribers', async function () {
        const broadcaster = createProgressBroadcaster();
        const failures: unknown[] = [];
        broadcaster.consumer.on('packageFailed', function (payload) {
            failures.push(payload);
        });

        await resolvePackages(
            {
                packageProcessor: {
                    ...stubPackageProcessor,
                    async resolveAndLink() {
                        throw new Error('resolve failed');
                    }
                },
                scheduler: iteratingScheduler([ 'package-a' ]),
                progressBroadcaster: broadcaster
            },
            configurationWithPackage()
        );

        assert.deepStrictEqual(failures, [
            { packageName: 'package-a', stage: 'resolveAndLink', message: 'resolve failed' }
        ]);
    });

    test('resolvePackages does NOT emit inputsResolved when no subscriber is registered', async function () {
        const realBroadcaster = createProgressBroadcaster();
        let emitCount = 0;
        const trackingBroadcaster: typeof realBroadcaster = {
            observe: realBroadcaster.observe,
            consumer: realBroadcaster.consumer,
            provider: {
                emit(eventName, payload) {
                    if (eventName === 'inputsResolved') {
                        emitCount += 1;
                    }
                    realBroadcaster.provider.emit(eventName, payload);
                },
                hasSubscribers: realBroadcaster.provider.hasSubscribers
            }
        };

        await resolvePackages(
            {
                packageProcessor: stubPackageProcessor,
                scheduler: iteratingScheduler([ 'package-a' ]),
                progressBroadcaster: trackingBroadcaster
            },
            configurationWithPackage()
        );

        assert.strictEqual(emitCount, 0);
    });
});
