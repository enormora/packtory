import { expect, test } from 'tstyche';
import type { PackageExportKey } from '../configuration/package-interface.ts';
import type { ShebangScript } from './executable-script.ts';
import type { BoundExplicitSurface, ManifestSurface, PackageRootLayout } from './manifest-surface.ts';
import type { ExportEntry } from './package-shape.ts';

test('a package export entry needs an import or declaration target', function () {
    expect<ExportEntry>().type.not.toBeAssignableFrom<Record<string, never>>();
});

test('every package export target is relative to the package root', function () {
    expect<ExportEntry>().type.not.toBeAssignableFrom<'index.json'>();
    expect<ExportEntry>().type.not.toBeAssignableFrom<
        { readonly import: 'index.js'; readonly types: './index.d.ts'; }
    >();
    expect<ExportEntry>().type.not.toBeAssignableFrom<
        { readonly import: './index.js'; readonly types: 'index.d.ts'; }
    >();
});

test('public export keys must be the package root or a package-relative subpath', function () {
    expect<PackageExportKey>().type.toBeAssignableFrom<'.' | './index.js'>();
    expect<PackageExportKey>().type.not.toBeAssignableFrom<'index.js'>();
});

test('a bound explicit surface needs a public module or executable', function () {
    expect<BoundExplicitSurface>().type.not.toBeAssignableFrom<{
        readonly mode: 'explicit';
        readonly modules: undefined;
        readonly executables: undefined;
    }>();
    expect<BoundExplicitSurface>().type.not.toBeAssignableFrom<{
        readonly mode: 'explicit';
        readonly modules: readonly [];
        readonly executables: readonly [];
    }>();
});

test('bound module exposures contain root files', function () {
    expect<BoundExplicitSurface>().type.not.toBeAssignableFrom<{
        readonly mode: 'explicit';
        readonly modules: readonly [{ readonly root: 'main'; readonly export: '.'; }];
        readonly executables: undefined;
    }>();
});

test('a bound implicit surface contains the default root files', function () {
    expect<ManifestSurface>().type.not.toBeAssignableFrom<{
        readonly mode: 'implicit';
        readonly defaultModuleRoot: 'main';
    }>();
});

test('a root layout must come from binding the root table and surface', function () {
    expect<PackageRootLayout>().type.not.toBeAssignableFrom<{
        readonly roots: { readonly main: { readonly javaScript: 'index.js'; }; };
        readonly surface: { readonly mode: 'implicit'; readonly defaultModuleRoot: 'main'; };
    }>();
});

test('a bound layout keeps its declared surface, manifest surface, and entry roots consistent', function () {
    type ExplicitLayout = Extract<PackageRootLayout, { readonly declaredSurface: { readonly mode: 'explicit'; }; }>;
    type FileLayout = Extract<PackageRootLayout, { readonly declaredSurface: { readonly mode: 'files'; }; }>;
    expect<ExplicitLayout['manifestSurface']['mode']>().type.toBe<'explicit'>();
    expect<FileLayout['manifestSurface']['mode']>().type.toBe<'files'>();
    expect<FileLayout['entryRoots']>().type.toBe<readonly []>();
});

test('a checked executable script has a shebang', function () {
    expect<ShebangScript['content']>().type.toBe<`#!${string}`>();
    expect<ShebangScript['content']>().type.not.toBeAssignableFrom<'export {};'>();
});
