import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ClassDeclaration,
    type ExportDeclaration,
    type ImportSpecifier,
    type NamespaceImport,
    type FunctionDeclaration,
    type SourceFile,
    type Statement,
    type VariableDeclaration
} from 'ts-morph';
import { resolvePackageModule } from './package-resolution.ts';

export type PackageExportDeclaration = ClassDeclaration | FunctionDeclaration | VariableDeclaration;

export type PackageBinding = PackageExportDeclaration | SourceFile;

type ModuleExportLookup = (source: SourceFile, name: string) => PackageBinding | undefined;

export const maximumReexportDepth = 64;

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

export function isNamedDeclaration(
    node: TypeScriptMorphNode | undefined
): node is ClassDeclaration | FunctionDeclaration {
    return TypeScriptMorphNode.isFunctionDeclaration(node) || TypeScriptMorphNode.isClassDeclaration(node);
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

function declaredExport(statement: Statement, name: string): PackageExportDeclaration | undefined {
    if (isNamedDeclaration(statement)) {
        return statement.hasExportKeyword() && statement.getName() === name ? statement : undefined;
    }
    if (!TypeScriptMorphNode.isVariableStatement(statement) || !statement.hasExportKeyword()) {
        return undefined;
    }
    return statement.getDeclarations().find(function (declaration) {
        return declaration.getName() === name;
    });
}

export function exportedNameOf(specifier: ReturnType<ExportDeclaration['getNamedExports']>[number]): string {
    return specifier.getAliasNode()?.getText() ?? specifier.getName();
}

function localSpecifierExport(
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

function reexportBinding(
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

function statementExport(
    statement: Statement,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    if (!TypeScriptMorphNode.isExportDeclaration(statement)) {
        return declaredExport(statement, name);
    }
    const specifier = statement.getModuleSpecifierValue();
    return specifier === undefined
        ? localSpecifierExport(statement, name, lookupModuleExport)
        : reexportBinding(statement, specifier, name, lookupModuleExport);
}

function exportBindingWithin(source: SourceFile, name: string, depth: number): PackageBinding | undefined {
    if (depth > maximumReexportDepth) {
        return undefined;
    }
    const lookupModuleExport: ModuleExportLookup = function (target, targetName) {
        return exportBindingWithin(target, targetName, depth + 1);
    };
    for (const statement of source.getStatements()) {
        const found = statementExport(statement, name, lookupModuleExport);
        if (found !== undefined) {
            return found;
        }
    }
    return undefined;
}

type KnownExport = { readonly binding: PackageBinding | undefined; };

const knownExports = new WeakMap<SourceFile, Map<string, KnownExport>>();

export function packageExportBinding(source: SourceFile, name: string): PackageBinding | undefined {
    const exports = knownExports.get(source) ?? new Map<string, KnownExport>();
    knownExports.set(source, exports);
    const known = exports.get(name) ?? { binding: exportBindingWithin(source, name, 0) };
    exports.set(name, known);
    return known.binding;
}

export function isPackageSource(source: SourceFile): boolean {
    return source.getFilePath().includes('/node_modules/');
}
