import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ExportDeclaration,
    type ImportSpecifier,
    type NamespaceImport,
    type SourceFile
} from 'ts-morph';
import { resolvePackageModule } from './package-resolution.ts';
import { isNamedDeclaration, type PackageBinding, type ModuleExportLookup } from './package-declaration.ts';

function importedModule(declaration: ImportSpecifier | NamespaceImport): SourceFile | undefined {
    const importDeclaration = declaration.getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration);
    return resolvePackageModule(importDeclaration.getModuleSpecifierValue(), declaration.getSourceFile());
}

function importedBinding(
    declaration: TypeScriptMorphNode | undefined,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const namespace = declaration?.asKind(SyntaxKind.NamespaceImport);
    if (namespace !== undefined) {
        return importedModule(namespace);
    }
    const specifier = declaration?.asKind(SyntaxKind.ImportSpecifier);
    if (specifier === undefined) {
        return undefined;
    }
    const target = importedModule(specifier);
    return target === undefined ? undefined : lookupModuleExport(target, specifier.getName());
}

function localBinding(
    declaration: TypeScriptMorphNode | undefined,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    if (isNamedDeclaration(declaration) || TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        return declaration;
    }
    return importedBinding(declaration, lookupModuleExport);
}

export function exportedNameOf(specifier: ReturnType<ExportDeclaration['getNamedExports']>[number]): string {
    return specifier.getAliasNode()?.getText() ?? specifier.getName();
}

export function localSpecifierExport(
    declaration: ExportDeclaration,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const specifier = declaration.getNamedExports().find(function (candidate) {
        return exportedNameOf(candidate) === name;
    });
    const [ target ] = specifier?.getLocalTargetDeclarations() ?? [];
    return localBinding(target, lookupModuleExport);
}
