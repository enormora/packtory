import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { LinkedBundleResource } from '../../../source/linker/linked-bundle.ts';
import { bundleResource } from '../../../source/test-libraries/bundle-fixtures.ts';
import { assertDefined } from '../../../source/test-libraries/deep-subset-assertion.ts';
import { createTestEliminator } from '../../../source/test-libraries/eliminator-fixtures.ts';
import {
    bundleForCodeFile,
    collectTargetPaths,
    indexTypeScriptBundle,
    indexTypeScriptContent,
    inputWithoutTransformations,
    inputs
} from '../../../source/test-libraries/eliminator-test-support.ts';
import type { AnalyzedBundle } from '../../../source/dead-code-eliminator/analyzed-bundle.ts';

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

suite('eliminator transformed code', function () {
    test('removes an unreachable function declaration and records the surviving bindings when transformations are enabled', async function () {
        const eliminator = createTestEliminator();
        const [ analyzed ] = await eliminator.eliminate(inputs(indexTypeScriptBundle()));
        const emitted = analyzed?.contents[0];
        assertDefined(emitted);
        assert.strictEqual(emitted.fileDescription.content.includes('dead'), false);
        assert.strictEqual(emitted.fileDescription.content.includes('live'), true);
        assert.deepStrictEqual(emitted.analysis.survivingBindings, new Set([ 'live' ]));
    });

    test('keeps exported destructuring bindings in an entry file', async function () {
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

    test('keeps a whole destructuring declarator when one bound identifier is reachable', async function () {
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

    test('preserves a pure destructuring declarator when one bound identifier is reachable', async function () {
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

    test('keeps shorthand property value bindings when an exported object literal uses them', async function () {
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

    test('keeps unreachable declarations when transformations are disabled', async function () {
        const eliminator = createTestEliminator();
        const result = await eliminator.eliminate(inputWithoutTransformations(indexTypeScriptBundle()));
        const emitted = result[0]?.contents[0];
        assertDefined(emitted);
        assert.strictEqual(emitted.fileDescription.content, indexTypeScriptContent);
    });

    test('recomposes the paired source map when a code file is transformed', async function () {
        const eliminator = createTestEliminator();
        const originalMap = originalIndexMap();
        const mapResource = pairedMapResource(originalMap);
        const [ analyzed ] = await eliminator.eliminate(inputs(indexTypeScriptBundle([ mapResource ])));
        assertRecomposedMap(analyzed, originalMap);
    });
});
