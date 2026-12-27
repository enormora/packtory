import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { LinkedBundleResource } from '../linker/linked-bundle.ts';
import { createProgressBroadcaster } from '../progress/progress-broadcaster.ts';
import { analyzedBundle, bundleResource, linkedBundle } from '../test-libraries/bundle-fixtures.ts';
import { createTestEliminator } from '../test-libraries/eliminator-fixtures.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import {
    bundleForCodeFile,
    collectTargetPaths,
    indexTypeScriptBundle,
    indexTypeScriptContent,
    inputWithoutTransformations,
    inputs
} from '../test-libraries/eliminator-test-support.ts';
import type { AnalyzedBundle } from './analyzed-bundle.ts';
import { createDeadCodeEliminator } from './eliminator.ts';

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

function originalIndexMap(): string {
    return JSON.stringify({
        version: 3,
        file: 'index.ts',
        sources: [ 'index.ts' ],
        sourcesContent: [ indexTypeScriptContent ],
        names: [],
        mappings: 'AAAA,SAAS,IAAI,IAAI,CAAC,OAAO,CAAC,CAAC,CAAC;AAC5B,OAAO,SAAS,IAAI,IAAI,CAAC,OAAO,CAAC,CAAC,CAAC,CAAC'
    });
}

function pairedMapResource(originalMap: string): LinkedBundleResource {
    return {
        ...bundleResource('/source/index.ts.map', { content: originalMap, targetFilePath: 'index.ts.map' }),
        isSubstituted: false
    };
}

function assertRecomposedMap(analyzed: AnalyzedBundle | undefined, originalMap: string): void {
    const emittedTargetPaths = collectTargetPaths(analyzed);
    assert.strictEqual(emittedTargetPaths.includes('index.ts.map'), true);
    assert.strictEqual(emittedTargetPaths.includes('index.ts'), true);
    const emittedMap = analyzed?.contents.find(function (resource) {
        return resource.fileDescription.targetFilePath === 'index.ts.map';
    });
    assertDefined(emittedMap);
    assert.notStrictEqual(emittedMap.fileDescription.content, originalMap);
    const parsed = JSON.parse(emittedMap.fileDescription.content) as {
        readonly mappings: string;
        readonly version: number;
    };
    assert.strictEqual(parsed.version, 3);
    assert.ok(parsed.mappings.length > 0);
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

        test('eliminate reports an empty result when given no input', async function () {
            const broadcaster = createProgressBroadcaster();
            const received: string[][] = [];
            broadcaster.consumer.on('eliminationCompleted', function (payload) {
                received.push(Array.from(packageNamesFor(payload.perBundle)));
            });
            const eliminator = createDeadCodeEliminator({
                createProject() {
                    return createProject();
                },
                progressBroadcaster: broadcaster.provider,
                trace: undefined
            });
            assert.deepStrictEqual(await eliminator.eliminate([]), []);
            assert.deepStrictEqual(received, [ [] ]);
        });

        test('eliminate emits elimination progress for the original input bundles', async function () {
            const broadcaster = createProgressBroadcaster();
            const received: string[][] = [];
            broadcaster.consumer.on('eliminationCompleted', function (payload) {
                received.push(Array.from(packageNamesFor(payload.perBundle)));
            });
            const eliminator = createDeadCodeEliminator({
                createProject() {
                    return createProject();
                },
                progressBroadcaster: broadcaster.provider,
                trace: undefined
            });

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
    });

    suite('transformed code and source maps', function () {
        test('eliminate accepts an analyzed bundle fixture and treats it like any linked bundle', async function () {
            const eliminator = createTestEliminator();
            const input: AnalyzedBundle = analyzedBundle({ name: 'package' });
            const [ analyzed ] = await eliminator.eliminate(inputs(input));
            assert.partialDeepStrictEqual(analyzed, {
                name: 'package',
                sideEffectsField: false
            });
        });

        test('eliminate removes an unreachable function declaration and records the surviving bindings when transformations are enabled', async function () {
            const eliminator = createTestEliminator();
            const [ analyzed ] = await eliminator.eliminate(inputs(indexTypeScriptBundle()));
            const emitted = analyzed?.contents[0];
            assertDefined(emitted);
            assert.strictEqual(emitted.fileDescription.content.includes('dead'), false);
            assert.strictEqual(emitted.fileDescription.content.includes('live'), true);
            assert.deepStrictEqual(emitted.analysis.survivingBindings, new Set([ 'live' ]));
        });

        test('eliminate keeps exported destructuring bindings in an entry file', async function () {
            const eliminator = createTestEliminator();
            const bundle = bundleForCodeFile({
                name: 'package',
                inputFilePath: '/source/index.ts',
                targetFilePath: 'index.ts',
                content: [
                    'const api = { live() { return 1; }, dead() { return 2; } };',
                    'export const { live, dead } = api;'
                ]
                    .join('\n')
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(bundle));
            const emitted = analyzed?.contents[0];
            assertDefined(emitted);
            assert.strictEqual(emitted.fileDescription.content.includes('export const { live, dead } = api;'), true);
            assert.deepStrictEqual(emitted.analysis.survivingBindings, new Set([ 'api', 'live', 'dead' ]));
        });

        test('eliminate keeps a whole destructuring declarator when one bound identifier is reachable', async function () {
            const eliminator = createTestEliminator();
            const bundle = bundleForCodeFile({
                name: 'package',
                inputFilePath: '/source/index.ts',
                targetFilePath: 'index.ts',
                content: [
                    'function build() { return { helper() { return 1; }, other() { return 2; } }; }',
                    'const { helper, other } = build();',
                    'export function live() { return helper(); }'
                ]
                    .join('\n')
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(bundle));
            const emitted = analyzed?.contents[0];
            assertDefined(emitted);
            assert.strictEqual(emitted.fileDescription.content.includes('const { helper, other } = build();'), true);
            assert.deepStrictEqual(emitted.analysis.survivingBindings, new Set([ 'helper', 'other', 'build', 'live' ]));
        });

        test('eliminate preserves a pure destructuring declarator when one bound identifier is reachable', async function () {
            const eliminator = createTestEliminator();
            const bundle = bundleForCodeFile({
                name: 'package',
                inputFilePath: '/source/index.ts',
                targetFilePath: 'index.ts',
                content: [ 'const { helper, other } = { helper: 1, other: 2 };', 'export const live = helper;' ].join(
                    '\n'
                )
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(bundle));
            const emitted = analyzed?.contents[0];
            assertDefined(emitted);
            assert.strictEqual(
                emitted.fileDescription.content.includes('const { helper, other } = { helper: 1, other: 2 };'),
                true
            );
            assert.deepStrictEqual(emitted.analysis.survivingBindings, new Set([ 'helper', 'other', 'live' ]));
        });

        test('eliminate keeps shorthand property value bindings when an exported object literal uses them', async function () {
            const eliminator = createTestEliminator();
            const bundle = bundleForCodeFile({
                name: 'package',
                inputFilePath: '/source/index.ts',
                targetFilePath: 'index.ts',
                content: [
                    'const globalSchema = 1;',
                    'const perPackageSchema = 2;',
                    'function run() { return 3; }',
                    'export const rule = { globalSchema, perPackageSchema, run };'
                ]
                    .join('\n')
            });
            const [ analyzed ] = await eliminator.eliminate(inputs(bundle));
            const emitted = analyzed?.contents[0];
            assertDefined(emitted);
            assert.strictEqual(emitted.fileDescription.content.includes('const globalSchema = 1;'), true);
            assert.strictEqual(emitted.fileDescription.content.includes('const perPackageSchema = 2;'), true);
            assert.strictEqual(emitted.fileDescription.content.includes('function run()'), true);
            assert.deepStrictEqual(
                emitted.analysis.survivingBindings,
                new Set([ 'globalSchema', 'perPackageSchema', 'run', 'rule' ])
            );
        });

        test('eliminate keeps unreachable declarations when transformations are disabled', async function () {
            const eliminator = createTestEliminator();
            const result = await eliminator.eliminate(inputWithoutTransformations(indexTypeScriptBundle()));
            const emitted = result[0]?.contents[0];
            assertDefined(emitted);
            assert.strictEqual(emitted.fileDescription.content, indexTypeScriptContent);
        });

        test('eliminate recomposes the paired source map when a code file is transformed', async function () {
            const eliminator = createTestEliminator();
            const originalMap = originalIndexMap();
            const mapResource = pairedMapResource(originalMap);
            const [ analyzed ] = await eliminator.eliminate(inputs(indexTypeScriptBundle([ mapResource ])));
            assertRecomposedMap(analyzed, originalMap);
        });
    });
});
