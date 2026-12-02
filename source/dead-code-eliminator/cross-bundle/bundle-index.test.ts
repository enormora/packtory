import assert from 'node:assert';
import { suite, test } from 'mocha';
import { linkedBundle } from '../../test-libraries/bundle-fixtures.ts';
import { createProject } from '../../test-libraries/typescript-project.ts';
import { indexBundles } from './bundle-index.ts';

suite('bundle-index', function () {
    test('indexBundles keys bundles by their name', function () {
        const indexed = indexBundles([
            { bundle: linkedBundle({ name: 'package-a' }), fileBindings: [] },
            { bundle: linkedBundle({ name: 'package-b' }), fileBindings: [] }
        ]);
        assert.deepStrictEqual(Array.from(indexed.keys()), [ 'package-a', 'package-b' ]);
    });

    test('indexBundles places each file binding into its file-path lookup map', function () {
        const project = createProject({
            withFiles: [
                { filePath: '/a/index.ts', content: '' },
                { filePath: '/a/helpers.ts', content: '' }
            ]
        });
        const indexed = indexBundles([
            {
                bundle: linkedBundle({ name: 'package-a' }),
                fileBindings: [
                    {
                        inputFilePath: '/a/index.ts',
                        parsedInputFilePath: '/a/index.ts',
                        targetFilePath: 'index.ts',
                        sourceFile: project.getSourceFileOrThrow('/a/index.ts'),
                        originalLineFor(node) {
                            return node.getStartLineNumber();
                        },
                        moduleReferences: [],
                        bindings: []
                    },
                    {
                        inputFilePath: '/a/helpers.ts',
                        parsedInputFilePath: '/a/helpers.ts',
                        targetFilePath: 'helpers.ts',
                        sourceFile: project.getSourceFileOrThrow('/a/helpers.ts'),
                        originalLineFor(node) {
                            return node.getStartLineNumber();
                        },
                        moduleReferences: [],
                        bindings: []
                    }
                ]
            }
        ]);
        const bundle = indexed.get('package-a');
        assert.deepStrictEqual(Array.from(bundle?.bindingsByFilePath.keys() ?? []), [ 'index.ts', 'helpers.ts' ]);
    });

    test('indexBundles attaches the originating bundle to each indexed entry', function () {
        const bundle = linkedBundle({ name: 'package-a' });
        const indexed = indexBundles([ { bundle, fileBindings: [] } ]);
        assert.strictEqual(indexed.get('package-a')?.bundle, bundle);
    });
});
