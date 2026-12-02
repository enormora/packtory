import assert from 'node:assert';
import { suite, test } from 'mocha';
import { resolvePackageSurface } from './resource-resolve-options.ts';

const mainRoot = { javaScript: '/source/index.js', declarationFile: '/source/index.d.ts' } as const;
const helperRoot = { javaScript: '/source/helper.js' } as const;

suite('resource-resolve-options', function () {
    test('resolvePackageSurface() derives an implicit surface defaulting to the first root', function () {
        const result = resolvePackageSurface({
            roots: { feature: helperRoot, main: mainRoot }
        });

        assert.deepStrictEqual(result, {
            mode: 'implicit',
            defaultModuleRoot: 'feature'
        });
    });

    test('resolvePackageSurface() preserves an explicit surface override', function () {
        const result = resolvePackageSurface({
            roots: { main: mainRoot, helper: helperRoot },
            surface: {
                mode: 'explicit',
                packageInterface: {
                    modules: [ { root: 'main', export: '.' } ]
                }
            }
        });

        assert.deepStrictEqual(result, {
            mode: 'explicit',
            packageInterface: {
                modules: [ { root: 'main', export: '.' } ]
            }
        });
    });

    test('resolvePackageSurface() supports packages without code roots', function () {
        assert.deepStrictEqual(resolvePackageSurface({ roots: {} }), { mode: 'files' });
    });
});
