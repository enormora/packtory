import assert from 'node:assert';
import { suite, test } from 'mocha';
import { executableShebangRoot } from '../test-libraries/package-surface-fixtures.ts';
import { bindManifestSurface } from './manifest-surface.ts';
import type { BundleLike } from './package-shape.ts';
import { buildExecutableField } from './executable-field.ts';

type SurfaceBundle = Pick<BundleLike, 'name' | 'roots' | 'surface'>;

const explicitCommandLineInterfaceBundle: SurfaceBundle = {
    name: 'package-a',
    roots: { commandLineInterface: executableShebangRoot('cli.js') },
    surface: {
        mode: 'explicit',
        packageInterface: { executables: [ { root: 'commandLineInterface', name: 'package-a-cli' } ] }
    }
};

const implicitCommandLineInterfaceBundle: SurfaceBundle = {
    name: 'package-a',
    roots: { commandLineInterface: executableShebangRoot('cli.js') },
    surface: { mode: 'implicit', defaultModuleRoot: 'commandLineInterface' }
};

suite('bin-field', function () {
    test('file-only packages have no executable', function () {
        const bundle: SurfaceBundle = { name: 'configs', roots: {}, surface: { mode: 'files' } };
        assert.strictEqual(buildExecutableField(bundle, bindManifestSurface(bundle)), undefined);
    });

    test('buildExecutableField dispatches to the explicit bin builder for an explicit surface', function () {
        assert.deepStrictEqual(
            buildExecutableField(
                explicitCommandLineInterfaceBundle,
                bindManifestSurface(explicitCommandLineInterfaceBundle)
            ),
            {
                'package-a-cli': './cli.js'
            }
        );
    });

    test('buildExecutableField dispatches to the implicit bin builder for an implicit surface', function () {
        assert.deepStrictEqual(
            buildExecutableField(
                implicitCommandLineInterfaceBundle,
                bindManifestSurface(implicitCommandLineInterfaceBundle)
            ),
            { 'package-a': './cli.js' }
        );
    });
});
