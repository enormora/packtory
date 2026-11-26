import {
    Node as TypeScriptMorphNode,
    type ExportDeclaration,
    type FunctionDeclaration,
    type SourceFile,
    type Statement,
    type VariableDeclaration
} from 'ts-morph';
import { resolveRuntimeModule } from '../runtime-module-resolution.ts';

export type PackageExportDeclaration = FunctionDeclaration | VariableDeclaration;

function localDeclaration(declaration: TypeScriptMorphNode): PackageExportDeclaration | undefined {
    if (TypeScriptMorphNode.isFunctionDeclaration(declaration)) {
        return declaration;
    }
    return TypeScriptMorphNode.isVariableDeclaration(declaration) ? declaration : undefined;
}

function declaredExport(statement: Statement, name: string): PackageExportDeclaration | undefined {
    if (TypeScriptMorphNode.isFunctionDeclaration(statement)) {
        return statement.hasExportKeyword() && statement.getName() === name ? statement : undefined;
    }
    if (!TypeScriptMorphNode.isVariableStatement(statement) || !statement.hasExportKeyword()) {
        return undefined;
    }
    return statement.getDeclarations().find(function (declaration) {
        return declaration.getName() === name;
    });
}

function localSpecifierExport(declaration: ExportDeclaration, name: string): PackageExportDeclaration | undefined {
    for (const specifier of declaration.getNamedExports()) {
        const exportedName = specifier.getAliasNode()?.getText() ?? specifier.getName();
        const [ target ] = exportedName === name ? specifier.getLocalTargetDeclarations() : [];
        if (target !== undefined) {
            return localDeclaration(target);
        }
    }
    return undefined;
}

function reexportedName(declaration: ExportDeclaration, name: string): string | undefined {
    if (declaration.getNamespaceExport() !== undefined) {
        return undefined;
    }
    const specifiers = declaration.getNamedExports();
    if (specifiers.length === 0) {
        return name;
    }
    const specifier = specifiers.find(function (candidate) {
        return (candidate.getAliasNode()?.getText() ?? candidate.getName()) === name;
    });
    return specifier?.getName();
}

type ModuleExportLookup = (source: SourceFile, name: string) => PackageExportDeclaration | undefined;

function statementExport(
    statement: Statement,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageExportDeclaration | undefined {
    if (!TypeScriptMorphNode.isExportDeclaration(statement)) {
        return declaredExport(statement, name);
    }
    const specifier = statement.getModuleSpecifierValue();
    if (specifier === undefined) {
        return localSpecifierExport(statement, name);
    }
    const sourceName = reexportedName(statement, name);
    if (sourceName === undefined) {
        return undefined;
    }
    const target = resolveRuntimeModule(specifier, statement.getSourceFile());
    return target === undefined ? undefined : lookupModuleExport(target, sourceName);
}

export function acyclicPackageExportDeclaration(
    source: SourceFile,
    name: string
): PackageExportDeclaration | undefined {
    for (const statement of source.getStatements()) {
        const found = statementExport(statement, name, acyclicPackageExportDeclaration);
        if (found !== undefined) {
            return found;
        }
    }
    return undefined;
}

export function isPackageSource(source: SourceFile): boolean {
    return source.getFilePath().includes('/node_modules/');
}
