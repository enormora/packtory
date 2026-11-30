import assert from 'node:assert';
import { suite, test } from 'mocha';
import { constant } from 'remeda';
import { externalDependencyAtPaths, generatedManifestResource } from '../test-libraries/bundle-fixtures.ts';
import { buildLineIndex } from '../source-transformation/line-index.ts';
import type { SourceMapTransform } from '../source-transformation/text-edits.ts';
import type { TransferableFileDescription } from '../file-manager/file-description.ts';
import { createSubstitutedResourceGraph } from './substituted-resource-graph.ts';

function createFileDescription(
    inputFilePath: string,
    targetFilePath = inputFilePath.slice(1)
): TransferableFileDescription {
    return {
        inputFilePath,
        targetFilePath,
        content: '',
        isExecutable: false
    };
}

function emptySubstitutedInputFilePaths(): ReadonlyMap<string, ReadonlySet<string>> {
    return new Map<string, ReadonlySet<string>>();
}

type DependencyReferenceFixture = {
    readonly name: string;
    readonly sourceSpecifier: string;
    readonly emittedSpecifier: string;
};

function dependency(name: string): DependencyReferenceFixture {
    return { name, sourceSpecifier: name, emittedSpecifier: name };
}

function sourceMapTransform(marker: number): SourceMapTransform {
    return {
        originalLineIndex: buildLineIndex('a'),
        transformedLineIndex: buildLineIndex('b'),
        atoms: [ { originalStart: 0, originalEnd: 1, newStart: marker } ]
    };
}

suite('substituted-resource-graph', function () {
    test('flatten() adds supplemental roots before explicit files and collects each resource once', function () {
        const graph = createSubstitutedResourceGraph();
        const connectEntryTo = graph.add('/entry.js', {
            fileDescription: createFileDescription('/entry.js', 'entry.js'),
            externalDependencies: [ dependency('left-pad') ],
            bundleDependencies: [ dependency('bundle-dependency') ],
            moduleReferences: [],
            substitutedInputFilePathsByPackageName: new Map([ [ 'bundle-dependency', new Set([ '/dep.js' ]) ] ]),
            sourceMapTransformsByTargetPath: new Map(),
            isSubstituted: true,
            isExplicitlyIncluded: false
        });
        const connectSharedTo = graph.add('/shared.js', {
            fileDescription: createFileDescription('/shared.js', 'shared.js'),
            externalDependencies: [ dependency('left-pad') ],
            bundleDependencies: [ dependency('bundle-dependency') ],
            moduleReferences: [],
            substitutedInputFilePathsByPackageName: new Map([ [ 'bundle-dependency', new Set([ '/other.js' ]) ] ]),
            sourceMapTransformsByTargetPath: new Map(),
            isSubstituted: false,
            isExplicitlyIncluded: false
        });
        graph.addLeaf('/extra.txt', {
            fileDescription: createFileDescription('/extra.txt', 'extra.txt'),
            moduleReferences: [],
            isExplicitlyIncluded: true
        });
        graph.add('/unreachable.txt', {
            fileDescription: createFileDescription('/unreachable.txt', 'unreachable.txt'),
            externalDependencies: [],
            bundleDependencies: [],
            moduleReferences: [],
            substitutedInputFilePathsByPackageName: emptySubstitutedInputFilePaths(),
            sourceMapTransformsByTargetPath: new Map(),
            isSubstituted: false,
            isExplicitlyIncluded: false
        });
        connectEntryTo('/shared.js');
        connectSharedTo('/entry.js');

        const result = graph.flatten([ '/entry.js', '/shared.js' ], function (retained) {
            assert.deepStrictEqual(retained.inputFilePaths, new Set([ '/extra.txt', '/entry.js', '/shared.js' ]));
            return [ '/shared.js', '/unreachable.txt' ];
        });

        assert.deepStrictEqual(
            result
                .contents
                .map(function (resource) {
                    return resource.fileDescription.inputFilePath;
                }),
            [ '/entry.js', '/shared.js', '/unreachable.txt', '/extra.txt' ]
        );
        assert.partialDeepStrictEqual(result, {
            linkedBundleDependencies: new Map([ [
                'bundle-dependency',
                externalDependencyAtPaths('bundle-dependency', [ 'entry.js', 'shared.js' ])
            ] ]),
            substitutedInputFilePathsByPackageName: new Map([ [
                'bundle-dependency',
                new Set([ '/dep.js', '/other.js' ])
            ] ]),
            externalDependencies: new Map([ [
                'left-pad',
                externalDependencyAtPaths('left-pad', [ 'entry.js', 'shared.js' ])
            ] ])
        });
    });

    test('flatten() preserves the generated-manifest marker on collected resources', function () {
        const graph = createSubstitutedResourceGraph();
        graph.addLeaf('/package.json', {
            fileDescription: generatedManifestResource('/package.json', '{}').fileDescription,
            moduleReferences: [],
            isExplicitlyIncluded: false,
            isGeneratedManifest: true
        });

        const result = graph.flatten([ '/package.json' ], constant([]));

        assert.strictEqual(result.contents[0]?.isGeneratedManifest, true);
    });

    test('flatten() appends repeated source map transforms for the same target path', function () {
        const graph = createSubstitutedResourceGraph();
        const first = sourceMapTransform(0);
        const second = sourceMapTransform(1);
        const connectEntryTo = graph.add('/entry.js', {
            fileDescription: createFileDescription('/entry.js', 'entry.js'),
            externalDependencies: [],
            bundleDependencies: [],
            moduleReferences: [],
            substitutedInputFilePathsByPackageName: emptySubstitutedInputFilePaths(),
            sourceMapTransformsByTargetPath: new Map([ [ 'shared.js', [ first ] ] ]),
            isSubstituted: false,
            isExplicitlyIncluded: false
        });
        graph.add('/shared.js', {
            fileDescription: createFileDescription('/shared.js', 'shared.js'),
            externalDependencies: [],
            bundleDependencies: [],
            moduleReferences: [],
            substitutedInputFilePathsByPackageName: emptySubstitutedInputFilePaths(),
            sourceMapTransformsByTargetPath: new Map([ [ 'shared.js', [ second ] ] ]),
            isSubstituted: false,
            isExplicitlyIncluded: false
        });
        connectEntryTo('/shared.js');

        const result = graph.flatten([ '/entry.js' ], constant([]));

        assert.deepStrictEqual(result.sourceMapTransformsByTargetPath.get('shared.js'), [ first, second ]);
    });
});
