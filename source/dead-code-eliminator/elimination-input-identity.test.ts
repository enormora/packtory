import assert from 'node:assert';
import { suite, test } from 'mocha';
import { bindPackageRootLayout, packageRoots } from '../package-surface/manifest-surface.ts';
import {
    applySourceTextEdits,
    toSourceMapTransform,
    type SourceMapTransformSequence
} from '../source-transformation/text-edits.ts';
import { bundleForCodeFile, inputForBundle } from '../test-libraries/eliminator-test-support.ts';
import type { EliminationInput } from './analyzed-bundle.ts';
import { eliminationInputIdentity } from './elimination-input-identity.ts';

function analysisIdentity(
    target: string,
    transforms: SourceMapTransformSequence | undefined,
    entryName: string
): string | null {
    const bundle = bundleForCodeFile({
        name: 'package',
        inputFilePath: '/source/index.js',
        targetFilePath: 'index.js',
        content: 'export const value = 42;'
    });
    const roots = Object.values(packageRoots(bundle.rootLayout).roots).map(function (root) {
        return [ entryName, root ] as const;
    });
    const input = inputForBundle({
        ...bundle,
        rootLayout: bindPackageRootLayout({
            name: bundle.name,
            roots: Object.fromEntries(roots),
            surface: { mode: 'implicit', defaultModuleRoot: entryName }
        }),
        sourceMapTransformsByTargetPath: transforms === undefined ? new Map() : new Map([ [ target, transforms ] ])
    });
    return eliminationInputIdentity([ [ input ] ]);
}

function eliminationInputWithContent(content: string): EliminationInput {
    return inputForBundle(bundleForCodeFile({
        name: 'package',
        inputFilePath: '/source/index.js',
        targetFilePath: 'index.js',
        content
    }));
}

suite('elimination input identity', function () {
    test('preserves cloned identities and distinguishes edited source contents', function () {
        const original = [ [ eliminationInputWithContent('export const value=42;') ] ] as const;
        const identity = eliminationInputIdentity(original);
        assert.notStrictEqual(identity, null);
        assert.strictEqual(eliminationInputIdentity(structuredClone(original)), identity);
        assert.notStrictEqual(
            eliminationInputIdentity([ [ eliminationInputWithContent('export const value=43;') ] ]),
            identity
        );
    });

    test('rejects nonserializable input metadata', function () {
        const input = eliminationInputWithContent('export const value=42;');
        const bundle = {
            ...input.bundle,
            describe() {
                return 'metadata';
            }
        };
        assert.strictEqual(eliminationInputIdentity([ [ { ...input, bundle } ] ]), null);
    });

    test('distinguishes a relocated root when the files and declared surface are identical', function () {
        const content = 'export const value = 42;';
        const input = eliminationInputWithContent(content);
        const { declaredSurface } = packageRoots(input.bundle.rootLayout);
        const rootLayout = bindPackageRootLayout({
            name: input.bundle.name,
            surface: declaredSurface,
            roots: {
                main: {
                    javaScript: {
                        inputFilePath: '/another-source/index.js',
                        targetFilePath: 'index.js',
                        isExecutable: false,
                        content
                    }
                }
            }
        });
        const relocated = { ...input, bundle: { ...input.bundle, rootLayout } };
        assert.notStrictEqual(eliminationInputIdentity([ [ input ] ]), eliminationInputIdentity([ [ relocated ] ]));
    });

    test('distinguishes source map targets and mappings when source code is unchanged', function () {
        const transform = toSourceMapTransform(applySourceTextEdits('export const value = 42;', []));
        const changed = toSourceMapTransform(applySourceTextEdits('\nexport const value = 42;', [
            { start: 0, end: 1, content: '' }
        ]));
        const identity = analysisIdentity('index.js', [ transform ], 'main');
        assert.notStrictEqual(identity, null);
        assert.notStrictEqual(analysisIdentity('other.js', [ transform ], 'main'), identity);
        assert.notStrictEqual(analysisIdentity('index.js', [ changed ], 'main'), identity);
        assert.notStrictEqual(analysisIdentity('index.js', undefined, 'main'), identity);
        assert.notStrictEqual(analysisIdentity('index.js', [ transform ], 'other'), identity);
    });
});
