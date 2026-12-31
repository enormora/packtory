import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import { createObservedProject, createProject } from '../test-libraries/typescript-project.ts';
import type {
    ArtifactModuleReference,
    ScannedArtifactReference
} from '../dependency-scanner/artifact-module-reference.ts';
import type { ResolvedBundle } from '../resource-resolver/resolved-bundle.ts';
import {
    bindFixtureRoots,
    analyzedBundleResource,
    bundleResource,
    generatedManifestResource,
    versionedBundleWithManifest
} from '../test-libraries/bundle-fixtures.ts';
import type { VersionedBundleWithManifest } from '../version-manager/versioned-bundle.ts';
import { createGraphFromResolvedBundle, type ResourceGraph } from './resource-graph.ts';
import { substituteDependencies } from './substitute-bundles.ts';

function bundleSource(packageName: string, inputFilePath: string): VersionedBundleWithManifest {
    const targetFilePath = inputFilePath.replace(/^\//u, '');
    const mainFile = { content: '', isExecutable: false, inputFilePath, targetFilePath };
    return versionedBundleWithManifest({
        contents: [
            analyzedBundleResource(inputFilePath, { targetFilePath })
        ],
        exportsField: { '.': { import: `./${targetFilePath}` } },
        mainFile,
        manifestFile: { content: '' },
        name: packageName,
        packageManifest: { name: packageName, version: '21' },
        roots: { main: { javaScript: mainFile } },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' },
        version: '21'
    });
}

function graphWithResources(contents: ResolvedBundle['contents']): ResourceGraph {
    return createGraphFromResolvedBundle(bindFixtureRoots({
        contents,
        roots: {
            main: {
                javaScript: { content: '', isExecutable: false, inputFilePath: '/entry.js', targetFilePath: 'entry.js' }
            }
        },
        surface: { mode: 'implicit', defaultModuleRoot: 'main' },
        externalDependencies: new Map(),
        name: 'test-bundle'
    }));
}

function graphWithEntry(
    content: string,
    directDependencies: ReadonlySet<string>,
    moduleReferences: readonly ScannedArtifactReference[],
    extraContents: ResolvedBundle['contents']
): ResourceGraph {
    const project = createProject({ withFiles: [ { filePath: '/entry.js', content } ] });
    return graphWithResources([
        { ...bundleResource('/entry.js', { content, directDependencies, moduleReferences }), project },
        ...extraContents
    ]);
}

function localAssetReference(targetFilePath: string): ScannedArtifactReference {
    return {
        type: 'local-asset',
        sourceSpecifier: './data.json',
        emittedSpecifier: './data.json',
        targetFilePath
    };
}

function linkedCodeReference(
    sourceSpecifier: string,
    emittedSpecifier: string,
    packageName: string,
    targetFilePath: string
): ArtifactModuleReference {
    return { type: 'linked-code', sourceSpecifier, emittedSpecifier, packageName, targetFilePath };
}

suite('substitute-bundles module references', function () {
    test('does not resolve imports when there are no packages to substitute', async function () {
        const manifest = '/node_modules/dependency/package.json';
        const { project, assertUnread } = await createObservedProject([
            { filePath: manifest, content: '{"main":"index.js"}' },
            { filePath: '/node_modules/dependency/index.js', content: 'export const value = 42;' }
        ]);
        const content = 'export { value } from "dependency";';
        project.createSourceFile('/entry.js', content);
        const graph = graphWithResources([ { ...bundleResource('/entry.js', { content }), project } ]);

        substituteDependencies(graph, [], []);

        assertUnread(manifest);
    });

    for (
        const content of [
            'import {readFile} from "node:fs";export const read=readFile;',
            'export {readFile} from "node:fs";'
        ]
    ) {
        test(`preserves references without a local source target in ${content}`, function () {
            const references: readonly ScannedArtifactReference[] = [ {
                type: 'external-package',
                sourceSpecifier: 'node:fs',
                emittedSpecifier: 'node:fs',
                packageName: 'node:fs'
            } ];
            const result = substituteDependencies(graphWithEntry(content, new Set(), references, []), [], [])
                .flatten([ '/entry.js' ], constant([]));

            assert.deepStrictEqual(
                result.contents.map(function (entry) {
                    return { content: entry.fileDescription.content, references: entry.moduleReferences };
                }),
                [ { content, references } ]
            );
        });
    }

    test('preserves local exports without resolving a module specifier', function () {
        const content = 'const value=1;export {value};';
        const result = substituteDependencies(graphWithEntry(content, new Set(), [], []), [], []).flatten([
            '/entry.js'
        ], constant([]));

        assert.deepStrictEqual(
            result.contents.map(function (entry) {
                return entry.fileDescription.content;
            }),
            [ content ]
        );
    });

    test('rewrites local asset module references when substituted', function () {
        const inputGraph = graphWithEntry(
            'import data from "./data.json";',
            new Set([ 'data.json' ]),
            [ localAssetReference('data.json') ],
            [
                bundleResource('/data.json', { content: '{"ok":true}', targetFilePath: 'data.json' })
            ]
        );

        const substitutedGraph = substituteDependencies(inputGraph, [ bundleSource('data-package', '/data.json') ], []);
        const result = substitutedGraph.flatten([ '/entry.js' ], constant([]));

        assert.deepStrictEqual(result.contents[0]?.moduleReferences, [
            linkedCodeReference('./data.json', 'data-package', 'data-package', 'data.json')
        ]);
    });

    test('leaves local module references unchanged when no replacement input path exists', function () {
        const inputGraph = graphWithEntry(
            'import data from "./data.json";',
            new Set<string>(),
            [
                localAssetReference('missing.json')
            ],
            []
        );

        const substitutedGraph = substituteDependencies(inputGraph, [ bundleSource('data-package', '/data.json') ], []);
        const result = substitutedGraph.flatten([ '/entry.js' ], constant([]));

        assert.deepStrictEqual(result.contents[0]?.moduleReferences, [
            localAssetReference('missing.json')
        ]);
    });

    test('rewrites generated manifest module references when substituted', function () {
        const inputGraph = graphWithEntry(
            'import manifest from "./package.json";',
            new Set([ 'package.json' ]),
            [
                {
                    type: 'generated-manifest',
                    sourceSpecifier: './package.json',
                    emittedSpecifier: './package.json',
                    targetFilePath: 'package.json'
                }
            ],
            [
                generatedManifestResource('/package.json', '{"name":"fixture"}')
            ]
        );

        const substitutedGraph = substituteDependencies(
            inputGraph,
            [ bundleSource('manifest-package', '/package.json') ],
            []
        );
        const result = substitutedGraph.flatten([ '/entry.js' ], constant([]));

        assert.deepStrictEqual(result.contents[0]?.moduleReferences, [
            linkedCodeReference('./package.json', 'manifest-package', 'manifest-package', 'package.json')
        ]);
    });
});
