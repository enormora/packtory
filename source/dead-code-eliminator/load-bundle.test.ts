import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { LinkedBundle, LinkedBundleResource } from '../linker/linked-bundle.ts';
import { linkedBundle, bundleResource } from '../test-libraries/bundle-fixtures.ts';
import { createProject } from '../test-libraries/typescript-project.ts';
import type { EliminationInput } from './analyzed-bundle.ts';
import { prepareEliminationInput } from './elimination-input.ts';
import { loadBundle } from './load-bundle.ts';

const indexFile = {
    inputFilePath: '/source/index.js',
    targetFilePath: 'index.js',
    content: 'export const value = 1;\n',
    isExecutable: false
};

function indexResource(): LinkedBundleResource {
    return {
        ...bundleResource('/source/index.js', {
            content: indexFile.content,
            targetFilePath: indexFile.targetFilePath
        }),
        isSubstituted: false
    };
}

function packageABundle(overrides: Partial<Parameters<typeof linkedBundle>[0]> = {}): LinkedBundle {
    return linkedBundle({
        name: 'package-a',
        roots: { main: { javaScript: indexFile } },
        contents: [ indexResource() ],
        ...overrides
    });
}

function loadInput(
    bundle: LinkedBundle,
    substitutionPublicModuleInputFilePaths: ReadonlySet<string> = new Set<string>()
): EliminationInput {
    return prepareEliminationInput(bundle, substitutionPublicModuleInputFilePaths, undefined);
}

suite('load-bundle', function () {
    test('loadBundle() leaves declaration literal types unchanged during runtime preparation', function () {
        const declaration = {
            ...bundleResource('/source/index.d.ts', {
                content: 'export declare const value: 1 | - 1;',
                targetFilePath: 'index.d.ts'
            }),
            isSubstituted: false
        };
        const bundle = packageABundle({
            contents: [ indexResource(), declaration ],
            roots: { main: { javaScript: indexFile, declarationFile: declaration.fileDescription } }
        });

        const result = loadBundle(createProject, loadInput(bundle), undefined);

        assert.strictEqual(result.loaded[1]?.sourceFile?.getFullText(), declaration.fileDescription.content);
    });

    test('loadBundle() keeps non-code resources out of source-file analysis', function () {
        const resource = {
            ...bundleResource('/source/readme.md', {
                content: 'Hello',
                targetFilePath: 'readme.md'
            }),
            isSubstituted: false
        };
        const bundle = packageABundle({ contents: [ indexResource(), resource ] });

        const result = loadBundle(createProject, loadInput(bundle), undefined);

        assert.deepStrictEqual(result.loaded[1], { resource, sourceFile: undefined });
        assert.strictEqual(result.fileBindings.length, 1);
    });

    test('loadBundle() overwrites duplicate source files inside one project', function () {
        const duplicateResource = {
            ...bundleResource('/source/index.js', {
                content: 'export const value = 2;\n',
                targetFilePath: 'index.js'
            }),
            isSubstituted: false
        };
        const bundle = packageABundle({ contents: [ indexResource(), duplicateResource ] });

        const result = loadBundle(createProject, loadInput(bundle), undefined);

        assert.strictEqual(result.fileBindings.length, 2);
        assert.strictEqual(result.fileBindings[1]?.sourceFile.getFullText(), duplicateResource.fileDescription.content);
    });

    test('preparing elimination rejects a missing public root', function () {
        const bundle = packageABundle({
            surface: {
                mode: 'explicit',
                packageInterface: {
                    modules: [ { root: 'missing', export: '.' } ]
                }
            }
        });

        assert.throws(function () {
            loadInput(bundle);
        }, /^Error: Bundle "package-a" is missing root "missing" referenced by its entry surface$/u);
    });

    test('loadBundle() seeds substitution public modules by target path', function () {
        const publicResource = {
            ...bundleResource('/source/public.js', {
                content: 'export const api = 1;\n',
                targetFilePath: 'public.js'
            }),
            isSubstituted: false
        };
        const bundle = packageABundle({ contents: [ indexResource(), publicResource ] });

        const result = loadBundle(createProject, loadInput(bundle, new Set([ '/source/public.js' ])), undefined);

        assert.strictEqual(result.reachability.localReachable.has('public.js::api'), true);
    });

    test('loadBundle() ignores missing substitution public modules', function () {
        const bundle = packageABundle();

        const result = loadBundle(createProject, loadInput(bundle, new Set([ '/source/missing.js' ])), undefined);

        assert.deepStrictEqual(result.reachability.localReachable, new Set([ 'index.js::value' ]));
    });
});
