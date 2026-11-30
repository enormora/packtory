import assert from 'node:assert';
import { suite, test } from 'mocha';
import { bindPackageRootLayout } from '../package-surface/manifest-surface.ts';
import {
    applySourceTextEdits,
    toSourceMapTransform,
    type SourceMapTransformSequence
} from '../source-transformation/text-edits.ts';
import { bundleForCodeFile, inputForBundle } from '../test-libraries/eliminator-test-support.ts';
import { bundleResource } from '../test-libraries/bundle-fixtures.ts';
import { assertDefined } from '../test-libraries/deep-subset-assertion.ts';
import type { EliminationInput } from './analyzed-bundle.ts';
import { eliminationInputIdentity } from './elimination-input-identity.ts';

const entryContent = "export { value } from './values.js';";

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
    const roots = Object.values(bundle.rootLayout.roots).map(function (root) {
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
        content: entryContent,
        extraResources: [ {
            ...bundleResource('/source/values.js', { targetFilePath: 'values.js', content }),
            isSubstituted: false
        } ]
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

    test('distinguishes root assignments when the files and entry paths are identical', function () {
        const { bundle } = eliminationInputWithContent('export const value = 42;');
        const [ entry, values ] = bundle.contents;
        assertDefined(entry);
        assertDefined(values);
        const roots = { entry: { javaScript: entry.fileDescription }, values: { javaScript: values.fileDescription } };

        function identityForMain(main: keyof typeof roots): string | null {
            const rootLayout = bindPackageRootLayout({
                name: bundle.name,
                surface: bundle.rootLayout.declaredSurface,
                roots: { ...roots, main: roots[main] }
            });
            return eliminationInputIdentity([ [ inputForBundle({ ...bundle, rootLayout }) ] ]);
        }

        assert.notStrictEqual(identityForMain('entry'), identityForMain('values'));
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
