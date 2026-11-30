import assert from 'node:assert';
import { suite, test } from 'mocha';
import { SyntaxKind } from 'ts-morph';
import { classifyReachabilityFixture, multiFileBindingsFor } from '../../test-libraries/reachability-test-support.ts';
import { assertDefined } from '../../test-libraries/deep-subset-assertion.ts';
import { createExportGraph } from './export-graph.ts';

suite('unknown dynamic import targets', function () {
    test('retains every runtime module export', function () {
        const files = multiFileBindingsFor([
            { filePath: 'index.js', content: 'export function probe(path){return import(path);}' },
            { filePath: 'library.js', content: 'export const value=42;' }
        ]);
        const entry = files[0];
        assertDefined(entry);
        const graph = createExportGraph({
            files: classifyReachabilityFixture(files),
            publicPaths: new Set([ 'index.js' ]),
            observedBindings: undefined
        });
        const expected = new Set([
            ...graph.externalTargets('index.js::probe'),
            ...graph.externalTargets('library.js::value')
        ]);
        assert.strictEqual(expected.size, 4);
        const targetSet = new Set(
            graph.dynamicTargets(entry.sourceFile.getFirstDescendantByKindOrThrow(SyntaxKind.CallExpression))
        );
        assert.deepStrictEqual(
            targetSet,
            expected
        );
    });
});
