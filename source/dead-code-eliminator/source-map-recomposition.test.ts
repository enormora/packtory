import assert from 'node:assert';
import { suite, test } from 'mocha';
import {
    buildTextTransformMap,
    toSourceMapTransform,
    type TextTransformMap
} from '../source-transformation/text-edits.ts';
import { analyzedBundleResource } from '../test-libraries/bundle-fixtures.ts';
import {
    buildMapPathTransformIndex,
    recomposePairedSourceMaps,
    type ResourceTransforms
} from './source-map-recomposition.ts';

function resourceOutput(transforms: readonly TextTransformMap[]): ResourceTransforms {
    return {
        resource: { fileDescription: { targetFilePath: 'a.js' } },
        transforms
    };
}

function removedDeclarationTransform(): TextTransformMap {
    return buildTextTransformMap('export const removed = 1;\n', '');
}

suite('source-map-recomposition', function () {
    test('buildMapPathTransformIndex maps each transform to the matching .map file path', function () {
        const index = buildMapPathTransformIndex([ resourceOutput([ removedDeclarationTransform() ]) ], new Map());

        assert.strictEqual(index.get('a.js.map')?.length, 1);
    });

    test('buildMapPathTransformIndex omits entries for resources without transforms', function () {
        const index = buildMapPathTransformIndex([ resourceOutput([]) ], new Map());

        assert.strictEqual(index.size, 0);
    });

    test('recomposePairedSourceMaps leaves unrelated resources unchanged when no transform matches', function () {
        const resource = analyzedBundleResource('/source/x.map', {
            targetFilePath: 'a.js.map',
            content: 'original-map'
        });

        assert.deepStrictEqual(recomposePairedSourceMaps([ resource ], new Map()), [ resource ]);
    });

    test('recomposePairedSourceMaps replaces the content for a resource whose map path has a transform', function () {
        const resource = analyzedBundleResource('/source/x.map', {
            targetFilePath: 'a.js.map',
            content: JSON.stringify({
                version: 3,
                file: 'a.js',
                sources: [ '/source/x.ts' ],
                sourcesContent: [],
                mappings: 'AAAA'
            })
        });
        const index = buildMapPathTransformIndex([ resourceOutput([ removedDeclarationTransform() ]) ], new Map());

        const recomposed = recomposePairedSourceMaps([ resource ], index);

        assert.strictEqual(recomposed.length, 1);
        assert.notStrictEqual(recomposed[0]?.fileDescription.content, resource.fileDescription.content);
    });

    test('recomposePairedSourceMaps applies declaration map transforms', function () {
        const resource = analyzedBundleResource('/source/x.map', {
            targetFilePath: 'index.d.ts.map',
            content: JSON.stringify({
                version: 3,
                file: 'index.d.ts',
                sources: [ '/source/index.ts' ],
                sourcesContent: [],
                mappings: 'AAAA'
            })
        });
        const linkerTransform = toSourceMapTransform(buildTextTransformMap(
            'import("./dep.js").Dep',
            'import("package").Dep'
        ));
        const index = buildMapPathTransformIndex([], new Map([ [ 'index.d.ts', [ linkerTransform ] ] ]));

        const recomposed = recomposePairedSourceMaps([ resource ], index);

        assert.notStrictEqual(recomposed[0]?.fileDescription.content, resource.fileDescription.content);
    });

    test('buildMapPathTransformIndex applies linker transforms before dead code elimination transforms without full code text', function () {
        const linkerTransform = toSourceMapTransform(buildTextTransformMap(
            'import "./dep.js";\nexport const live = 1;\n',
            'import "package";\nexport const live = 1;\n'
        ));
        const deadCodeEliminationTransform = buildTextTransformMap(
            'import "package";\nconst dead = 1;\nexport const live = 1;\n',
            'import "package";\nexport const live = 1;\n'
        );

        const index = buildMapPathTransformIndex(
            [ resourceOutput([ deadCodeEliminationTransform ]) ],
            new Map([ [ 'a.js', [ linkerTransform ] ] ])
        );
        const transforms = index.get('a.js.map') ?? [];
        const firstTransform = transforms[0] as Record<string, unknown>;

        assert.strictEqual(transforms.length, 2);
        assert.strictEqual(transforms[0], linkerTransform);
        assert.strictEqual(Object.hasOwn(firstTransform, 'originalCode'), false);
        assert.strictEqual(Object.hasOwn(firstTransform, 'transformedCode'), false);
    });
});
