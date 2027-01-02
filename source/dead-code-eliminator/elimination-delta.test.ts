import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { LinkedBundle } from '../linker/linked-bundle.ts';
import {
    analyzedBundle,
    analyzedBundleResource,
    analyzedGeneratedManifest,
    externalDependency
} from '../test-libraries/bundle-fixtures.ts';
import { bundleForCodeFile } from '../test-libraries/eliminator-test-support.ts';
import { captureEliminationDelta, restoreEliminationDelta } from './elimination-delta.ts';

function linkedSource(): LinkedBundle {
    return bundleForCodeFile({
        name: 'example',
        inputFilePath: '/source/index.js',
        targetFilePath: 'index.js',
        content: 'const dead = 1; export const live = 2;'
    });
}

function listTwice<Entry>(entry: Entry): [Entry, Entry] {
    return [ entry, entry ];
}

suite('elimination delta', function () {
    test('restores analyzed contents on a newly linked bundle', function () {
        const source = linkedSource();
        const transformed = analyzedBundle({
            ...source,
            sideEffectsField: false,
            contents: [ analyzedBundleResource('/source/index.js', { content: 'export const live = 2;' }) ]
        });
        const restored = restoreEliminationDelta(source, captureEliminationDelta(source, transformed));

        assert.deepStrictEqual(restored, transformed);
    });

    test('restores an omitted side-effects field from a serialized delta', function () {
        const original = linkedSource();
        const analyzed = analyzedBundle({ ...original, contents: [], sideEffectsField: undefined });
        const delta = captureEliminationDelta(original, analyzed);

        assert.strictEqual(restoreEliminationDelta(original, delta).sideEffectsField, undefined);
    });

    test('restores a rewritten source map that was explicitly included', function () {
        const mapPath = '/source/index.js.map';
        const original = analyzedBundleResource(mapPath, { isExplicitlyIncluded: true, content: 'original map' });
        const source = { ...linkedSource(), contents: [ original ] };
        const mapped = analyzedBundleResource(mapPath, { isExplicitlyIncluded: true, content: 'recomposed map' });
        const transformed = analyzedBundle({ ...source, contents: [ mapped ], sideEffectsField: false });
        const restored = restoreEliminationDelta(source, captureEliminationDelta(source, transformed));

        assert.deepStrictEqual(restored.contents, [ mapped ]);
    });

    test('restores unchanged generated manifest content from the linked input', function () {
        const manifest = analyzedGeneratedManifest('/source/package.json', '{"type":"module"}');
        const source = { ...linkedSource(), contents: [ manifest ] };
        const analyzed = analyzedBundle({ ...source, contents: [ manifest ], sideEffectsField: false });
        const delta = captureEliminationDelta(source, analyzed);

        assert.deepStrictEqual(restoreEliminationDelta(source, delta), analyzed);
    });

    test('omits unchanged content from the persisted resource', function () {
        const manifest = analyzedGeneratedManifest('/source/package.json', '{"type":"module"}');
        const source = { ...linkedSource(), contents: [ manifest ] };
        const analyzed = analyzedBundle({ ...source, contents: [ manifest ] });

        assert.strictEqual(captureEliminationDelta(source, analyzed).resources[0]?.content, null);
    });

    test('rejects duplicate cached resource paths', function () {
        const source = linkedSource();
        const resource = analyzedBundleResource('/source/index.js', { content: 'export const live = 2;' });
        const analyzed = analyzedBundle({ ...source, contents: [ resource, resource ] });
        const delta = captureEliminationDelta(source, analyzed);

        assert.throws(function () {
            restoreEliminationDelta(source, delta);
        }, /resource is not owned in order/u);
    });

    test('rejects resource paths from another package', function () {
        const source = linkedSource();
        const delta = captureEliminationDelta(
            source,
            analyzedBundle({ ...source, contents: [], name: 'other-package' })
        );

        assert.throws(function () {
            restoreEliminationDelta(source, delta);
        }, { code: 'ERR_ASSERTION' });
    });

    suite('ownership of cached entries', function () {
        test('restores only the retained references of a linked dependency', function () {
            const dependency = externalDependency('linked-package', [ '/source/index.js', '/source/pruned.js' ]);
            const source = {
                ...linkedSource(),
                linkedBundleDependencies: new Map([ [ dependency.name, dependency ] ]),
                substitutedInputFilePathsByPackageName: new Map([
                    [ dependency.name, new Set([ '/source/linked.js' ]) ],
                    [ 'unused', new Set([ '/source/unused.js' ]) ]
                ])
            };
            const retained = externalDependency(dependency.name);
            const transformed = analyzedBundle({
                ...source,
                contents: [],
                linkedBundleDependencies: new Map([ [ dependency.name, retained ] ])
            });
            const restored = restoreEliminationDelta(source, captureEliminationDelta(source, transformed));

            assert.deepStrictEqual(
                [ restored.linkedBundleDependencies, restored.substitutedInputFilePathsByPackageName ],
                [
                    transformed.linkedBundleDependencies,
                    new Map([ [ dependency.name, new Set([ '/source/linked.js' ]) ] ])
                ]
            );
        });

        test('rejects a cached dependency reference that is listed twice', function () {
            const dependency = externalDependency('external-package');
            const source = { ...linkedSource(), externalDependencies: new Map([ [ dependency.name, dependency ] ]) };
            const delta = captureEliminationDelta(source, analyzedBundle({ ...source, contents: [] }));
            const externalDependencies = delta.externalDependencies.map(function ({ name, references }) {
                return { name, references: listTwice(references[0]) };
            });

            assert.throws(function () {
                restoreEliminationDelta(source, { ...delta, externalDependencies });
            }, { code: 'ERR_ASSERTION' });
        });

        test('rejects a cached direct dependency that the linked resource does not have', function () {
            const source = linkedSource();
            const resource = analyzedBundleResource('/source/index.js', {
                directDependencies: new Set([ '/source/foreign.js' ])
            });
            const delta = captureEliminationDelta(source, analyzedBundle({ ...source, contents: [ resource ] }));

            assert.throws(function () {
                restoreEliminationDelta(source, delta);
            }, { code: 'ERR_ASSERTION' });
        });

        test('rejects cached manifest content that differs from the linked manifest', function () {
            const manifest = analyzedGeneratedManifest('/source/package.json', '{"type":"module"}');
            const changed = analyzedGeneratedManifest('/source/package.json', '{"type":"commonjs"}');
            const source = { ...linkedSource(), contents: [ manifest ] };
            const delta = captureEliminationDelta(source, analyzedBundle({ ...source, contents: [ changed ] }));

            assert.throws(function () {
                restoreEliminationDelta(source, delta);
            }, { code: 'ERR_ASSERTION' });
        });

        test('rejects linked bundles that contain the same path twice', function () {
            const resource = analyzedBundleResource('/source/index.js');
            const source = { ...linkedSource(), contents: [ resource, resource ] };
            const delta = captureEliminationDelta(source, analyzedBundle({ ...source, contents: [ resource ] }));

            assert.throws(function () {
                restoreEliminationDelta(source, delta);
            }, { code: 'ERR_ASSERTION' });
        });
    });

    test('rejects a dependency reference to a file outside the original metadata', function () {
        const dependency = externalDependency('external-package');
        const source = { ...linkedSource(), externalDependencies: new Map([ [ dependency.name, dependency ] ]) };
        const foreign = externalDependency(dependency.name, [ '/source/unrelated.js' ]);
        const transformed = analyzedBundle({
            ...source,
            contents: [],
            externalDependencies: new Map([ [ dependency.name, foreign ] ])
        });
        const delta = captureEliminationDelta(source, transformed);

        assert.throws(function () {
            restoreEliminationDelta(source, delta);
        }, { code: 'ERR_ASSERTION' });
    });

    test('rejects a cached resource absent from the freshly linked bundle', function () {
        const differentArtifact = analyzedBundle({
            ...linkedSource(),
            contents: [ analyzedBundleResource('/source/foreign.js') ]
        });

        assert.throws(function () {
            restoreEliminationDelta(linkedSource(), captureEliminationDelta(linkedSource(), differentArtifact));
        }, /resource is not owned in order/u);
    });
});
