import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createProgressBroadcaster } from '../progress/progress-broadcaster.ts';
import { analyzedBundle, bundleResource, linkedBundle } from '../test-libraries/bundle-fixtures.ts';
import { createTestEliminator } from '../test-libraries/eliminator-fixtures.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import { bundleForCodeFile, inputs, inputWithoutTransformations } from '../test-libraries/eliminator-test-support.ts';
import type { AnalyzedBundle } from './analyzed-bundle.ts';
import { createDeadCodeEliminator, type InspectableDeadCodeEliminator } from './eliminator.ts';

function assertDefined<T>(value: T | undefined): asserts value is T {
    if (value === undefined) {
        assert.fail('expected value to be defined');
    }
}

type NamedBundle = {
    readonly packageName: string;
};

function packageNamesFor(bundles: readonly NamedBundle[]): readonly string[] {
    return Array.from(bundles, function (bundle) {
        return bundle.packageName;
    });
}

type EliminationProgress = {
    readonly eliminator: InspectableDeadCodeEliminator;
    readonly received: readonly (readonly string[])[];
};

function observeEliminationProgress(): EliminationProgress {
    const broadcaster = createProgressBroadcaster();
    const received: (readonly string[])[] = [];
    broadcaster.consumer.on('eliminationCompleted', function (payload) {
        received.push(packageNamesFor(payload.perBundle));
    });
    const eliminator = createDeadCodeEliminator({
        createProject,
        progressBroadcaster: broadcaster.provider,
        trace: undefined
    });
    return { eliminator, received };
}

suite('eliminator bundle analysis', function () {
    suite('bundle result metadata', function () {
        test('eliminate returns one analyzed bundle per linked bundle', async function () {
            const eliminator = createTestEliminator();
            const result = await eliminator.eliminate(inputs(linkedBundle({ name: 'a' }), linkedBundle({ name: 'b' })));
            assert.strictEqual(result.length, 2);
        });

        test('eliminate preserves the bundle name', async function () {
            const eliminator = createTestEliminator();
            const [ analyzed ] = await eliminator.eliminate(inputs(linkedBundle({ name: 'package' })));
            assert.strictEqual(analyzed?.name, 'package');
        });

        test('eliminate keeps unused declarations when transformations are disabled', async function () {
            const content = 'function unused() {}\nexport const value = 1;';
            const bundle = bundleForCodeFile({
                name: 'package',
                inputFilePath: '/source/index.js',
                targetFilePath: 'index.js',
                content
            });
            const [ analyzed ] = await createTestEliminator().eliminate(inputWithoutTransformations(bundle));
            assert.strictEqual(analyzed?.contents[0]?.fileDescription.content, content);
        });

        test('eliminate reports an empty result when given no input', async function () {
            const { eliminator, received } = observeEliminationProgress();
            assert.deepStrictEqual(await eliminator.eliminate([]), []);
            assert.deepStrictEqual(received, [ [] ]);
        });

        test('eliminate emits elimination progress for the original input bundles', async function () {
            const { eliminator, received } = observeEliminationProgress();

            await eliminator.eliminate(
                inputs(linkedBundle({ name: 'package-a' }), linkedBundle({ name: 'package-b' }))
            );

            assert.deepStrictEqual(received, [ [ 'package-a', 'package-b' ] ]);
        });

        test('eliminate populates analysis on every resource', async function () {
            const eliminator = createTestEliminator();
            const eliminationInputs = inputs(
                linkedBundle({
                    name: 'package',
                    contents: [
                        {
                            ...bundleResource('/a.txt', { isExplicitlyIncluded: true }),
                            isSubstituted: false
                        },
                        {
                            ...bundleResource('/b.txt', { isExplicitlyIncluded: true }),
                            isSubstituted: false
                        }
                    ]
                })
            );
            const [ analyzed ] = await eliminator.eliminate(
                eliminationInputs
            );
            assert.strictEqual(analyzed?.contents.length, 2);
            for (const resource of analyzed.contents) {
                assert.deepStrictEqual(resource.analysis, {
                    survivingBindings: new Set<string>(),
                    sideEffectStatements: [],
                    sideEffectImports: new Set<string>()
                });
            }
        });

        test('eliminate sets sideEffectsField to false for empty bundles', async function () {
            const eliminator = createTestEliminator();
            const result = await eliminator.eliminate(inputs(linkedBundle({ name: 'a' }), linkedBundle({ name: 'b' })));
            for (const bundle of result) {
                assert.strictEqual(bundle.sideEffectsField, false);
            }
        });

        test('eliminate preserves resource fields and uses empty analysis defaults on non-code files', async function () {
            const eliminator = createTestEliminator();
            const resource = { ...bundleResource('/source/LICENSE', { content: 'Hello' }), isSubstituted: false };
            const [ analyzed ] = await eliminator.eliminate(
                inputs(linkedBundle({ name: 'package', contents: [ resource ] }))
            );
            const emitted = analyzed?.contents[0];
            assertDefined(emitted);
            assert.partialDeepStrictEqual(emitted, {
                fileDescription: resource.fileDescription,
                isSubstituted: false,
                directDependencies: resource.directDependencies,
                isExplicitlyIncluded: resource.isExplicitlyIncluded,
                analysis: {
                    survivingBindings: new Set<string>(),
                    sideEffectStatements: [],
                    sideEffectImports: new Set<string>()
                }
            });
        });

        test('eliminate accepts an analyzed bundle fixture and treats it like any linked bundle', async function () {
            const eliminator = createTestEliminator();
            const input: AnalyzedBundle = analyzedBundle({ name: 'package' });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.partialDeepStrictEqual(analyzed, {
                name: 'package',
                sideEffectsField: false
            });
        });
    });
});
