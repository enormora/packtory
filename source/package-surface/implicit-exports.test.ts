import assert from 'node:assert';
import { suite, test } from 'mocha';
import { content, rootWithSource } from '../test-libraries/package-surface-fixtures.ts';
import { bindPackageRootLayout, packageRoots } from './manifest-surface.ts';
import type { BundleLike, ImplicitSurface } from './package-shape.ts';
import { buildImplicitExportsField as renderSurface } from './implicit-exports.ts';

function buildImplicitExportsField(
    bundle: Pick<BundleLike, 'contents' | 'exportPackageManifest' | 'name' | 'roots'>,
    surface: ImplicitSurface,
    paths: ReadonlySet<string>
): ReturnType<typeof renderSurface> {
    const { manifestSurface } = packageRoots(bindPackageRootLayout({ ...bundle, surface }));
    assert.strictEqual(manifestSurface.mode, 'implicit');
    return renderSurface(bundle, manifestSurface, paths);
}

suite('implicit-exports', function () {
    test('combines root exports and substitution exports for the implicit branch', function () {
        const result = buildImplicitExportsField(
            {
                name: 'package-a',
                roots: { main: rootWithSource('/source/index.js', 'index.js') },
                contents: [ content('/source/index.js', 'index.js'), content('/source/public.js', 'public.js') ]
            },
            { mode: 'implicit', defaultModuleRoot: 'main' },
            new Set([ '/source/public.js' ])
        );

        assert.deepStrictEqual(result, {
            '.': { import: './index.js' },
            './public.js': { import: './public.js' }
        });
    });

    test('appends the package.json export when exportPackageManifest is true', function () {
        const result = buildImplicitExportsField(
            {
                name: 'package-a',
                exportPackageManifest: true,
                roots: { main: rootWithSource('/source/index.js', 'index.js') },
                contents: []
            },
            { mode: 'implicit', defaultModuleRoot: 'main' },
            new Set()
        );

        assert.strictEqual(result['./package.json'], './package.json');
    });
});
