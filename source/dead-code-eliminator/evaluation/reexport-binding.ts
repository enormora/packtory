import type { ExportDeclaration, SourceFile } from 'ts-morph';
import { resolvePackageModule } from './package-resolution.ts';
import type { PackageBinding, ModuleExportLookup } from './package-declaration.ts';
import { exportedNameOf } from './local-specifier-export.ts';

function namedReexportBinding(
    declaration: ExportDeclaration,
    target: SourceFile,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const specifiers = declaration.getNamedExports();
    if (specifiers.length === 0) {
        return name === 'default' ? undefined : lookupModuleExport(target, name);
    }
    const specifier = specifiers.find(function (candidate) {
        return exportedNameOf(candidate) === name;
    });
    return specifier === undefined ? undefined : lookupModuleExport(target, specifier.getName());
}

export function reexportBinding(
    declaration: ExportDeclaration,
    specifier: string,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const target = resolvePackageModule(specifier, declaration.getSourceFile());
    if (target === undefined) {
        return undefined;
    }
    const namespace = declaration.getNamespaceExport();
    if (namespace === undefined) {
        return namedReexportBinding(declaration, target, name, lookupModuleExport);
    }
    return namespace.getName() === name ? target : undefined;
}
