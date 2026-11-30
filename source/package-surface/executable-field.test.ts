import assert from 'node:assert';
import { suite, test } from 'mocha';
import { executableShebangRoot } from '../test-libraries/package-surface-fixtures.ts';
import { bindPackageRootLayout } from './manifest-surface.ts';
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
        const rootLayout = bindPackageRootLayout(bundle);
        assert.strictEqual(buildExecutableField({ name: bundle.name, rootLayout }), undefined);
    });

    test('buildExecutableField dispatches to the explicit bin builder for an explicit surface', function () {
        const rootLayout = bindPackageRootLayout(explicitCommandLineInterfaceBundle);
        assert.deepStrictEqual(
            buildExecutableField({ name: explicitCommandLineInterfaceBundle.name, rootLayout }),
            {
                'package-a-cli': './cli.js'
            }
        );
    });

    test('buildExecutableField dispatches to the implicit bin builder for an implicit surface', function () {
        const rootLayout = bindPackageRootLayout(implicitCommandLineInterfaceBundle);
        assert.deepStrictEqual(
            buildExecutableField({ name: implicitCommandLineInterfaceBundle.name, rootLayout }),
            { 'package-a': './cli.js' }
        );
    });
});
