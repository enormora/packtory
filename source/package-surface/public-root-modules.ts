import { map } from 'remeda';
import type { PackageExportKey } from '../configuration/package-interface.ts';
import type { ExplicitSurface, RootFileDescription } from './package-shape.ts';
import { toPackageSpecifier } from './specifier-syntax.ts';

type ModuleEntries = NonNullable<ExplicitSurface['packageInterface']['modules']>;

type BoundModuleExport<TRoot> = {
    readonly export: PackageExportKey;
    readonly root: TRoot;
};

export type BoundModuleExports<TRoot> = readonly [BoundModuleExport<TRoot>, ...(readonly BoundModuleExport<TRoot>[])];

export function bindModuleExports<TRoot extends RootFileDescription>(
    entries: ModuleEntries,
    bindRoot: (identifier: string) => TRoot
): BoundModuleExports<TRoot> {
    return map(entries, function (entry) {
        return { export: entry.export, root: bindRoot(entry.root) };
    });
}

type BoundPublicModule = {
    readonly specifier: string;
    readonly root: RootFileDescription;
};

export function publicModulesFor(
    packageName: string,
    modules: BoundModuleExports<RootFileDescription> | undefined
): readonly BoundPublicModule[] {
    return (modules ?? []).map(function ({ export: exportKey, root }) {
        return { root, specifier: toPackageSpecifier(packageName, exportKey) };
    });
}
