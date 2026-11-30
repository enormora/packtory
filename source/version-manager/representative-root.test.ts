import assert from 'node:assert';
import { suite, test } from 'mocha';
import type { RootFileDescription } from '../resource-resolver/resolved-bundle.ts';
import { bindPackageRootLayout, packageRoots } from '../package-surface/manifest-surface.ts';
import type { PackageSurface } from '../package-surface/surface.ts';
import { resolveRepresentativeRoot as representativeRoot } from './representative-root.ts';

const indexRoot: RootFileDescription = {
    javaScript: { inputFilePath: '/source/index.js', targetFilePath: 'index.js', content: '', isExecutable: false }
};

const featureRoot: RootFileDescription = {
    javaScript: { inputFilePath: '/source/feature.js', targetFilePath: 'feature.js', content: '', isExecutable: false },
    declarationFile: {
        inputFilePath: '/source/feature.d.ts',
        targetFilePath: 'feature.d.ts',
        content: '',
        isExecutable: false
    }
};

const commandLineInterfaceRoot: RootFileDescription = {
    javaScript: {
        inputFilePath: '/source/cli.js',
        targetFilePath: 'cli.js',
        content: '#!/usr/bin/env node',
        isExecutable: true
    }
};

type BundleWithRoots = {
    readonly name: string;
    readonly roots: Readonly<Record<string, RootFileDescription>>;
    readonly surface: PackageSurface;
};

function resolveRepresentativeRoot(bundle: BundleWithRoots): RootFileDescription | undefined {
    return representativeRoot(packageRoots(bindPackageRootLayout(bundle)).manifestSurface);
}

suite('representative-root', function () {
    test('file-only packages have no representative code root', function () {
        assert.strictEqual(
            resolveRepresentativeRoot({ name: 'configs', roots: {}, surface: { mode: 'files' } }),
            undefined
        );
    });

    test('resolveRepresentativeRoot returns the implicit defaultModuleRoot for an implicit surface', function () {
        assert.deepStrictEqual(
            resolveRepresentativeRoot({
                name: 'package-a',
                roots: { main: indexRoot },
                surface: { mode: 'implicit', defaultModuleRoot: 'main' }
            }),
            indexRoot
        );
    });

    test('resolveRepresentativeRoot returns the first explicit module root', function () {
        assert.deepStrictEqual(
            resolveRepresentativeRoot({
                name: 'package-a',
                roots: { main: indexRoot, feature: featureRoot },
                surface: {
                    mode: 'explicit',
                    packageInterface: { modules: [ { root: 'feature', export: '.' } ] }
                }
            }),
            featureRoot
        );
    });

    test('resolveRepresentativeRoot falls back to the first explicit bin root when no modules are declared', function () {
        assert.deepStrictEqual(
            resolveRepresentativeRoot({
                name: 'package-a',
                roots: { commandLineInterface: commandLineInterfaceRoot },
                surface: {
                    mode: 'explicit',
                    packageInterface: { executables: [ { root: 'commandLineInterface', name: 'package-a' } ] }
                }
            }),
            commandLineInterfaceRoot
        );
    });

    test('resolveRepresentativeRoot throws when the selected representative root is missing', function () {
        assert.throws(function () {
            resolveRepresentativeRoot({
                name: 'package-a',
                roots: {},
                surface: {
                    mode: 'explicit',
                    packageInterface: { modules: [ { root: 'missing', export: '.' } ] }
                }
            });
        }, /^Error: Package "package-a" references unknown root "missing"$/u);
    });
});
