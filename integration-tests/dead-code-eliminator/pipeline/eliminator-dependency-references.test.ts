import assert from 'node:assert';
import { suite, test } from 'mocha';
import { bundleResource, externalDependency, linkedBundle } from '../../../source/test-libraries/bundle-fixtures.ts';
import { createTestEliminator } from '../../../source/test-libraries/eliminator-fixtures.ts';
import { inputs } from '../../../source/test-libraries/eliminator-test-support.ts';
import type { LinkedDiscoveredResource } from '../../../source/linker/linked-bundle.ts';

function transformedResource(content: string): LinkedDiscoveredResource {
    return {
        ...bundleResource('/source/index.js', { content, targetFilePath: 'index.js' }),
        isSubstituted: false
    };
}

suite('eliminator dependency references', function () {
    test('preserves a single dependency reference from surviving code', async function () {
        const eliminator = createTestEliminator();
        const input = linkedBundle({
            name: 'a',
            contents: [ transformedResource('import { api } from "dep";\nexport const value = api;\n') ],
            externalDependencies: new Map([ [ 'dep', externalDependency('dep', [ '/source/index.js' ]) ] ])
        });

        const [ analyzed ] = await eliminator.eliminate(inputs(input));

        assert.deepStrictEqual(analyzed?.externalDependencies.get('dep')?.references, [
            { targetFilePath: 'index.js', sourceSpecifier: 'dep', emittedSpecifier: 'dep' }
        ]);
    });

    test('drops stale explicit dependency references for surviving packages', async function () {
        const eliminator = createTestEliminator();
        const input = linkedBundle({
            name: 'a',
            contents: [ transformedResource('import { api } from "dep/live";\nexport const value = api;\n') ],
            externalDependencies: new Map([ [
                'dep',
                {
                    name: 'dep',

                    references: [
                        {
                            targetFilePath: 'index.js',
                            sourceSpecifier: 'dep/dead',
                            emittedSpecifier: 'dep/dead'
                        }
                    ]
                }
            ] ])
        });

        const [ analyzed ] = await eliminator.eliminate(inputs(input));

        assert.deepStrictEqual(Array.from(analyzed?.externalDependencies.keys() ?? []), []);
    });

    test('deduplicates dependency references by source path, source specifier, and emitted specifier', async function () {
        const eliminator = createTestEliminator();
        const input = linkedBundle({
            name: 'a',
            contents: [
                transformedResource(
                    'import live from "dep/live";\nimport alias from "dep/alias";\nexport { live, alias };\n'
                )
            ],
            externalDependencies: new Map([ [
                'dep',
                {
                    name: 'dep',

                    references: [
                        { targetFilePath: 'index.js', sourceSpecifier: 'live-a', emittedSpecifier: 'dep/live' },
                        { targetFilePath: 'index.js', sourceSpecifier: 'live-b', emittedSpecifier: 'dep/live' },
                        { targetFilePath: 'index.js', sourceSpecifier: 'live-a', emittedSpecifier: 'dep/live' },
                        { targetFilePath: 'index.js', sourceSpecifier: 'live-a', emittedSpecifier: 'dep/alias' }
                    ]
                }
            ] ])
        });

        const [ analyzed ] = await eliminator.eliminate(inputs(input));

        assert.deepStrictEqual(analyzed?.externalDependencies.get('dep')?.references, [
            { targetFilePath: 'index.js', sourceSpecifier: 'live-a', emittedSpecifier: 'dep/live' },
            { targetFilePath: 'index.js', sourceSpecifier: 'live-b', emittedSpecifier: 'dep/live' },
            { targetFilePath: 'index.js', sourceSpecifier: 'live-a', emittedSpecifier: 'dep/alias' }
        ]);
    });
});
