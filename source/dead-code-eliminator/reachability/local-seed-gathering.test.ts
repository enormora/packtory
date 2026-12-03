import assert from 'node:assert';
import { suite, test } from 'mocha';
import { classifySideEffects } from '../../test-libraries/side-effect-classifier-test-support.ts';
import { fileBindingsFor } from '../../test-libraries/reachability-test-support.ts';
import { createExportGraph } from '../exports/export-graph.ts';
import { classifyFileBindings } from '../side-effect-classifier.ts';
import { buildDeclarationNodeIndex } from './binding-identifier.ts';
import { gatherLocalSeeds } from './local-seed-gathering.ts';

function gatherSeedsForSingleBinding(
    content: string,
    inputFilePath: string,
    entryPoints: ReadonlySet<string>
): Set<string> {
    const files = classifyFileBindings([ fileBindingsFor(inputFilePath, content) ], classifySideEffects);
    const graph = createExportGraph({
        files,
        publicPaths: entryPoints,
        observedBindings: undefined
    });
    return gatherLocalSeeds({
        files,
        entryPointFilePaths: entryPoints,
        declarationIndex: buildDeclarationNodeIndex(files),
        bundleName: 'package',
        trace: undefined
    }, graph);
}

suite('local-seed-gathering', function () {
    test('gatherLocalSeeds adds entry-point exported bindings to the seed set', function () {
        const seeds = gatherSeedsForSingleBinding('export const foo = 1;', '/index.ts', new Set([ '/index.ts' ]));

        assert.strictEqual(seeds.has('/index.ts::foo'), true);
    });

    test('gatherLocalSeeds ignores exported bindings of non-entry-point files', function () {
        const seeds = gatherSeedsForSingleBinding('export const foo = 1;', '/lib.ts', new Set([ '/index.ts' ]));

        assert.strictEqual(seeds.has('/lib.ts::foo'), false);
    });

    test('gatherLocalSeeds ignores exported bindings from declaration files outside entry points', function () {
        const seeds = gatherSeedsForSingleBinding(
            'export declare const foo: string;',
            '/private.d.ts',
            new Set([ '/index.ts' ])
        );

        assert.strictEqual(seeds.has('/private.d.ts::foo'), false);
    });

    test('gatherLocalSeeds ignores non-exported bindings of entry-point files', function () {
        const seeds = gatherSeedsForSingleBinding('const foo = 1;', '/index.ts', new Set([ '/index.ts' ]));

        assert.deepStrictEqual(seeds, new Set<string>());
    });

    test('gatherLocalSeeds returns an empty set when the bundle has no impure statements and no entry exports', function () {
        const seeds = gatherSeedsForSingleBinding('const foo = 1;', '/index.ts', new Set<string>());

        assert.deepStrictEqual(seeds, new Set<string>());
    });
});
