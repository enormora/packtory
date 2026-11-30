import assert from 'node:assert';
import { suite, test } from 'mocha';
import { linkedBundle } from '../test-libraries/bundle-fixtures.ts';
import { bindPackageRootLayout } from './manifest-surface.ts';
import { buildExportsField } from './export-map.ts';
import { explicitPackageSurface, implicitPackageSurface } from './surface.ts';

function assertExportsEntryExists(exportsField: unknown): void {
    if (typeof exportsField !== 'object' || exportsField === null) {
        assert.fail('expected an exports object');
    }
    assert.strictEqual(Object.hasOwn(exportsField, '.'), true);
}

suite('export-map', function () {
    test('file-only packages export each file directly without a JavaScript entry point', function () {
        const bundle = {
            name: 'configs',
            roots: {},
            surface: { mode: 'files' } as const,
            contents: [
                { fileDescription: { inputFilePath: '/source/base.json', targetFilePath: 'tsconfig.json' } },
                { fileDescription: { inputFilePath: '/source/node.json', targetFilePath: 'presets/node.json' } },
                { fileDescription: { inputFilePath: '/source/readme.md', targetFilePath: 'readme.md' } }
            ]
        };
        const rootLayout = bindPackageRootLayout(bundle);
        assert.deepStrictEqual(
            buildExportsField({ ...bundle, rootLayout }, new Set()),
            {
                './tsconfig.json': './tsconfig.json',
                './presets/node.json': './presets/node.json',
                './readme.md': './readme.md'
            }
        );
        assert.deepStrictEqual(
            buildExportsField(
                { ...bundle, rootLayout, exportPackageManifest: true },
                new Set()
            ),
            {
                './tsconfig.json': './tsconfig.json',
                './presets/node.json': './presets/node.json',
                './readme.md': './readme.md',
                './package.json': './package.json'
            }
        );
    });

    test('buildExportsField uses the explicit-mode builder when the bundle surface is explicit', function () {
        const bundle = linkedBundle({
            surface: explicitPackageSurface({ modules: [ { root: 'main', export: '.' } ] })
        });

        const exportsField = buildExportsField(bundle, new Set());

        assertExportsEntryExists(exportsField);
    });

    test('buildExportsField uses the implicit-mode builder when the bundle surface is implicit', function () {
        const bundle = linkedBundle({ surface: implicitPackageSurface('main') });

        const exportsField = buildExportsField(bundle, new Set());

        assertExportsEntryExists(exportsField);
    });
});
