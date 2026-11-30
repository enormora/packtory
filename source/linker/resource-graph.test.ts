import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    bindFixtureRoots,
    bundleResource,
    externalDependencyAtPaths,
    generatedManifestResource
} from '../test-libraries/bundle-fixtures.ts';
import type { TransferableFileDescription } from '../file-manager/file-description.ts';
import { createGraphFromResolvedBundle, type ResourceGraph } from './resource-graph.ts';

function createFileDescription(inputFilePath: string): TransferableFileDescription {
    const targetFilePath = inputFilePath.slice(1);

    return {
        inputFilePath,
        targetFilePath,
        content: '',
        isExecutable: false
    };
}

const entryDescription = createFileDescription('/entry.js');

suite('resource-graph', function () {
    test('binds edges and module references to the last owner of an asset target', function () {
        const reference = {
            type: 'local-asset',
            sourceSpecifier: './data.json',
            emittedSpecifier: './data.json',
            targetFilePath: 'data.json'
        } as const;
        const entry = bundleResource('/entry.js', {
            directDependencies: new Set([ 'data.json', 'missing.json' ]),
            moduleReferences: [ reference ]
        });
        const resolvedBundle = bindFixtureRoots({
            name: 'package-a',
            contents: [
                entry,
                bundleResource('/data.json', { targetFilePath: 'data.json', content: '{"original":true}' }),
                bundleResource('/override.json', {
                    targetFilePath: 'data.json',
                    content: '{"override":true}',
                    isExplicitlyIncluded: true
                })
            ],
            roots: { main: { javaScript: entry.fileDescription } },
            surface: { mode: 'implicit', defaultModuleRoot: 'main' },
            externalDependencies: new Map()
        });
        const graph = createGraphFromResolvedBundle(resolvedBundle);

        const visited: Parameters<Parameters<ResourceGraph['traverse']>[0]>[0][] = [];
        graph.traverse(function (node) {
            visited.push(node);
        });
        const root = visited.find(function ({ identifier }) {
            return identifier === '/entry.js';
        });

        assert.deepStrictEqual({
            directDependencies: root?.adjacentNodeIdentifiers,
            moduleReferences: root?.data.moduleReferences
        }, {
            directDependencies: new Set([ '/override.json' ]),
            moduleReferences: [ { artifactReference: reference, replacementSourcePath: '/override.json' } ]
        });
    });

    test('visits shared and cyclic references once in breadth-first order', function () {
        const entry = bundleResource('/entry.js', { directDependencies: new Set([ 'left.js', 'right.js' ]) });
        const resolvedBundle = bindFixtureRoots({
            name: 'package-a',
            contents: [
                entry,
                bundleResource('/left.js', { directDependencies: new Set([ 'shared.js', 'right.js' ]) }),
                bundleResource('/right.js', { directDependencies: new Set([ 'shared.js', 'left.js' ]) }),
                bundleResource('/shared.js')
            ],
            roots: { main: { javaScript: entry.fileDescription } },
            surface: { mode: 'implicit', defaultModuleRoot: 'main' },
            externalDependencies: new Map()
        });
        const graph = createGraphFromResolvedBundle(resolvedBundle);

        const visited: string[] = [];
        graph.traverse(function ({ identifier }) {
            visited.push(identifier);
        });

        assert.deepStrictEqual(visited, [ '/entry.js', '/left.js', '/right.js', '/shared.js' ]);
    });

    test('rejects one input file registered under multiple targets', function () {
        const original = bundleResource('/data.json');
        const copy = bundleResource('/data.json', { isExplicitlyIncluded: true, targetFilePath: 'copy.json' });
        assert.throws(function () {
            const resolvedBundle = bindFixtureRoots({
                name: 'package-a',
                contents: [ original, copy ],
                roots: { main: { json: original.fileDescription } },
                surface: { mode: 'implicit', defaultModuleRoot: 'main' },
                externalDependencies: new Map()
            });
            return createGraphFromResolvedBundle(resolvedBundle);
        }, { message: 'Node with id "/data.json" already exists' });
    });

    test('createGraphFromResolvedBundle() keeps only external dependencies referenced by each resource', function () {
        const root = {
            javaScript: entryDescription
        } as const;
        const resolvedBundle = bindFixtureRoots({
            name: 'package-a',
            contents: [
                {
                    fileDescription: entryDescription,
                    directDependencies: new Set([ 'other.js' ]),
                    moduleReferences: [],
                    isExplicitlyIncluded: false
                },
                {
                    fileDescription: createFileDescription('/other.js'),
                    directDependencies: new Set<string>(),
                    moduleReferences: [],
                    isExplicitlyIncluded: false
                }
            ],
            roots: { main: root },
            surface: { mode: 'implicit', defaultModuleRoot: 'main' } as const,
            externalDependencies: new Map([
                [ 'left-pad', externalDependencyAtPaths('left-pad', [ 'entry.js' ]) ],
                [
                    'referenced',
                    {
                        name: 'referenced',

                        references: [
                            {
                                targetFilePath: 'entry.js',
                                sourceSpecifier: 'referenced/source',
                                emittedSpecifier: 'referenced'
                            },
                            {
                                targetFilePath: 'other.js',
                                sourceSpecifier: 'referenced/other',
                                emittedSpecifier: 'referenced'
                            }
                        ]
                    }
                ],
                [
                    'stale-reference',
                    {
                        name: 'stale-reference',

                        references: [
                            {
                                targetFilePath: 'not-entry.js',
                                sourceSpecifier: 'stale-reference/not-entry',
                                emittedSpecifier: 'stale-reference'
                            }
                        ]
                    }
                ],
                [ 'unused', externalDependencyAtPaths('unused', [ 'not-used.js' ]) ]
            ])
        });
        const graph = createGraphFromResolvedBundle(resolvedBundle);
        const visited: {
            readonly identifier: string;
            readonly externalDependencies: readonly { readonly name: string; }[] | undefined;
        }[] = [];

        graph.traverse(function (node) {
            visited.push({ identifier: node.identifier, externalDependencies: node.data.externalDependencies });
        });

        assert.deepStrictEqual(visited, [
            {
                identifier: '/entry.js',
                externalDependencies: [
                    { name: 'left-pad', sourceSpecifier: 'left-pad', emittedSpecifier: 'left-pad' },
                    { name: 'referenced', sourceSpecifier: 'referenced/source', emittedSpecifier: 'referenced' }
                ]
            },
            {
                identifier: '/other.js',
                externalDependencies: [
                    { name: 'referenced', sourceSpecifier: 'referenced/other', emittedSpecifier: 'referenced' }
                ]
            }
        ]);
    });

    test('createGraphFromResolvedBundle() preserves the generated-manifest marker on resources', function () {
        const root = {
            javaScript: entryDescription
        } as const;
        const resolvedBundle = bindFixtureRoots({
            name: 'package-a',
            contents: [
                {
                    fileDescription: entryDescription,
                    directDependencies: new Set([ 'package.json' ]),
                    moduleReferences: [],
                    isExplicitlyIncluded: false
                },
                generatedManifestResource('/package.json', '{}')
            ],
            roots: { main: root },
            surface: { mode: 'implicit', defaultModuleRoot: 'main' } as const,
            externalDependencies: new Map()
        });
        const graph = createGraphFromResolvedBundle(resolvedBundle);
        const manifestNodeData: { readonly isGeneratedManifest?: true | undefined; }[] = [];

        graph.traverse(function (node) {
            if (node.identifier === '/package.json') {
                manifestNodeData.push(node.data);
            }
        });

        assert.deepStrictEqual(manifestNodeData, [
            {
                fileDescription: {
                    content: '{}',
                    isExecutable: false,
                    inputFilePath: '/package.json',
                    targetFilePath: 'package.json'
                },
                isExplicitlyIncluded: false,
                isGeneratedManifest: true,
                moduleReferences: []
            }
        ]);
    });
});
