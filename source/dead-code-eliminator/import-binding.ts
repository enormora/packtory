import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ImportClause,
    type ImportSpecifier,
    type NamespaceImport
} from 'ts-morph';

export type ImportBinding = ImportClause | ImportSpecifier | NamespaceImport;

export function importBindingOf(node: TypeScriptMorphNode | undefined): ImportBinding | undefined {
    return node?.asKind(SyntaxKind.ImportSpecifier) ?? node?.asKind(SyntaxKind.ImportClause) ??
        node?.asKind(SyntaxKind.NamespaceImport);
}

export function importedExportName(declaration: ImportBinding): string | undefined {
    if (TypeScriptMorphNode.isNamespaceImport(declaration)) {
        return undefined;
    }
    return TypeScriptMorphNode.isImportClause(declaration) ? 'default' : declaration.getNameNode().compilerNode.text;
}

export function isTypeOnlyImport(declaration: TypeScriptMorphNode): boolean {
    return declaration.getFirstAncestorByKind(SyntaxKind.ImportDeclaration)?.isTypeOnly() === true ||
        declaration.asKind(SyntaxKind.ImportSpecifier)?.isTypeOnly() === true;
}
