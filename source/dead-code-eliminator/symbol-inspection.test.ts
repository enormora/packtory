import assert from 'node:assert';
import { suite, test } from 'mocha';
import { createTestEliminator, createTracedTestEliminator } from '../test-libraries/eliminator-fixtures.ts';
import { createDeadCodeEliminationTraceCollector } from '../test-libraries/dead-code-elimination-trace-fixtures.ts';
import { analyzedBundle, analyzedBundleResource, linkedBundle } from '../test-libraries/bundle-fixtures.ts';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import { consumerBundleWith, inputs, producerBundleWith } from '../test-libraries/eliminator-test-support.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import { loadResources } from './load-resource.ts';
import { inspectBundleSymbols, locateSymbols, type SymbolLocation } from './symbol-inspection.ts';

function locationOf(targetFilePath: string, name: string): SymbolLocation {
    return { identifier: `${targetFilePath}::${name}`, targetFilePath, name, line: 1, kind: 'VariableDeclaration' };
}

const analyzed = analyzedBundle({
    contents: [
        analyzedBundleResource('/source/index.js', {
            targetFilePath: 'index.js',
            analysis: { survivingBindings: new Set([ 'api' ]) }
        })
    ]
});

suite('symbol inspection', function () {
    test('locates the symbols of code files and skips other resources', function () {
        const { contents } = linkedBundle({
            contents: [
                analyzedBundleResource('/source/data.json', { targetFilePath: 'data.json', content: '{"answer":42}' }),
                analyzedBundleResource('/source/index.js', {
                    targetFilePath: 'index.js',
                    content: 'const helper = 1;\nexport function api() { return helper; }'
                })
            ]
        });
        assert.deepStrictEqual(locateSymbols(loadResources(createProject, contents)), [
            {
                identifier: 'index.js::helper',
                targetFilePath: 'index.js',
                name: 'helper',
                line: 1,
                kind: 'VariableDeclaration'
            },
            {
                identifier: 'index.js::api',
                targetFilePath: 'index.js',
                name: 'api',
                line: 2,
                kind: 'FunctionDeclaration'
            }
        ]);
    });

    test('explains each symbol in the order of its file and name', function () {
        const chain = [ { binding: 'index.js::api', reason: 'entry-export', consumerPackage: undefined } ] as const;
        const { symbols } = inspectBundleSymbols(
            true,
            [ locationOf('index.js', 'unused'), locationOf('index.js', 'api'), locationOf('dead.js', 'value') ],
            analyzed,
            new Map([ [ 'index.js::api', chain ] ])
        );
        assert.deepStrictEqual(symbols, [
            {
                packagePath: './dead.js',
                name: 'value',
                line: 1,
                kind: 'VariableDeclaration',
                decision: 'removed',
                reason: 'unreachable',
                chain: []
            },
            {
                packagePath: './index.js',
                name: 'api',
                line: 1,
                kind: 'VariableDeclaration',
                decision: 'kept',
                reason: 'reachable',
                chain
            },
            {
                packagePath: './index.js',
                name: 'unused',
                line: 1,
                kind: 'VariableDeclaration',
                decision: 'removed',
                reason: 'unreachable',
                chain: []
            }
        ]);
    });

    test('keeps every symbol when transformations are disabled', function () {
        const { symbols } = inspectBundleSymbols(false, [ locationOf('index.js', 'unused') ], analyzed, new Map());
        assert.deepStrictEqual(
            symbols.map(function ({ decision, reason }) {
                return { decision, reason };
            }),
            [ { decision: 'kept', reason: 'dead-code-elimination-disabled' } ]
        );
    });

    test('returns the inspected bundle', function () {
        assert.strictEqual(inspectBundleSymbols(true, [], analyzed, new Map()).bundle, analyzed);
    });

    test('reports cross-package seeds without confusing identical binding names in different packages', async function () {
        const trace = createDeadCodeEliminationTraceCollector();
        const inspected = await createTracedTestEliminator(trace.collector).inspectSymbols(inputs(
            producerBundleWith('export const used = 1;\nexport const unused = 2;'),
            consumerBundleWith(
                'if (false) {\n console.log("unreachable");\n}\nimport { used } from "producer/helpers.ts";\nexport const api = used;'
            )
        ));
        const producerInspection = inspected.find(function (entry) {
            return entry.bundle.name === 'producer';
        });
        assertDefined(producerInspection);
        const used = producerInspection.symbols.find(function (symbol) {
            return symbol.name === 'used';
        });
        assertDefined(used);
        assert.deepStrictEqual(
            { decision: used.decision, chain: used.chain },
            {
                decision: 'kept',
                chain: [ { binding: 'helpers.ts::used', reason: 'named-import', consumerPackage: 'consumer' } ]
            }
        );
        assert.deepStrictEqual(
            trace.events.flatMap(function (event) {
                return event.type === 'cross-bundle-seed-added' && event.reason === 'named-import'
                    ? event.line
                    : [];
            }),
            [ 4 ]
        );
        assert.strictEqual(
            producerInspection
                .symbols
                .find(function (symbol) {
                    return symbol.name === 'unused';
                })
                ?.decision,
            'removed'
        );
    });

    test('handles empty inspections', async function () {
        assert.deepStrictEqual(await createTestEliminator().inspectSymbols([]), []);
    });
});
