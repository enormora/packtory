import assert from 'node:assert';
import { suite, test } from 'mocha';
import { plainRoot, rootWithDeclaration } from '../test-libraries/package-surface-fixtures.ts';
import { bindPackageRootLayout, packageRoots } from './manifest-surface.ts';
import type { BundleLike, ExplicitSurface } from './package-shape.ts';
import { buildExplicitExportsField as renderSurface } from './explicit-exports.ts';

const mainOnlyBundle = { name: 'package-a', roots: { main: plainRoot('index.js') } };
const rootSurface: ExplicitSurface = {
    mode: 'explicit',
    packageInterface: { modules: [ { root: 'main', export: '.' } ] }
};

function buildExplicitExportsField(
    bundle: Pick<BundleLike, 'exportPackageManifest' | 'name' | 'roots'>,
    surface: ExplicitSurface
): ReturnType<typeof renderSurface> {
    const { manifestSurface } = packageRoots(bindPackageRootLayout({ ...bundle, surface }));
    assert.strictEqual(manifestSurface.mode, 'explicit');
    return renderSurface(bundle, manifestSurface);
}

suite('explicit-exports', function () {
    test('maps the "." export key to the root\'s import target without a types entry', function () {
        assert.deepStrictEqual(buildExplicitExportsField(mainOnlyBundle, rootSurface)['.'], { import: './index.js' });
    });

    test('adds a types entry when the root has a declaration file', function () {
        const bundle = {
            name: 'package-a',
            roots: { main: rootWithDeclaration('', 'index.js', '', 'index.d.ts') }
        };

        assert.deepStrictEqual(buildExplicitExportsField(bundle, rootSurface)['.'], {
            import: './index.js',
            types: './index.d.ts'
        });
    });

    test("maps a subpath export to its root's import target", function () {
        const bundle = {
            name: 'package-a',
            roots: { main: plainRoot('index.js'), commandLineInterface: plainRoot('cli.js') }
        };
        const surface: ExplicitSurface = {
            mode: 'explicit',
            packageInterface: {
                modules: [
                    { root: 'main', export: '.' },
                    { root: 'commandLineInterface', export: './cli' }
                ]
            }
        };

        assert.deepStrictEqual(buildExplicitExportsField(bundle, surface)['./cli'], { import: './cli.js' });
    });

    test('returns an empty record when packageInterface declares only executables and no modules', function () {
        const bundle = { name: 'package-a', roots: { commandLineInterface: plainRoot('cli.js') } };
        const surface: ExplicitSurface = {
            mode: 'explicit',
            packageInterface: { executables: [ { root: 'commandLineInterface', name: 'package-a' } ] }
        };

        assert.deepStrictEqual(buildExplicitExportsField(bundle, surface), {});
    });

    test('emits a type-only root export when a bin-only package root has a declaration file', function () {
        const bundle = {
            name: 'package-a',
            roots: { commandLineInterface: rootWithDeclaration('', 'cli.js', '', 'cli.d.ts') }
        };
        const surface: ExplicitSurface = {
            mode: 'explicit',
            packageInterface: { executables: [ { root: 'commandLineInterface', name: 'package-a' } ] }
        };

        assert.deepStrictEqual(buildExplicitExportsField(bundle, surface), { '.': { types: './cli.d.ts' } });
    });

    test('includes the package.json export when exportPackageManifest is true', function () {
        const result = buildExplicitExportsField({ ...mainOnlyBundle, exportPackageManifest: true }, rootSurface);

        assert.strictEqual(result['./package.json'], './package.json');
    });

    test('throws when an export references an unknown root', function () {
        const surface: ExplicitSurface = {
            mode: 'explicit',
            packageInterface: { modules: [ { root: 'missing', export: '.' } ] }
        };

        assert.throws(function () {
            buildExplicitExportsField(mainOnlyBundle, surface);
        }, /^Error: Package "package-a" references unknown root "missing"$/u);
    });
});
