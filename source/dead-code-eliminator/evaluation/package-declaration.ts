import {
    Node as TypeScriptMorphNode,
    type SourceFile,
    type ClassDeclaration,
    type FunctionDeclaration,
    type Statement,
    type VariableDeclaration
} from 'ts-morph';

export type PackageExportDeclaration = ClassDeclaration | FunctionDeclaration | VariableDeclaration;

export type PackageBinding = PackageExportDeclaration | SourceFile;

export type ModuleExportLookup = (source: SourceFile, name: string) => PackageBinding | undefined;

export function isNamedDeclaration(
    node: TypeScriptMorphNode | undefined
): node is ClassDeclaration | FunctionDeclaration {
    return TypeScriptMorphNode.isFunctionDeclaration(node) || TypeScriptMorphNode.isClassDeclaration(node);
}

export function declaredExport(statement: Statement, name: string): PackageExportDeclaration | undefined {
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
