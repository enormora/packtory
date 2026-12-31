import { Node as TypeScriptMorphNode, SyntaxKind } from 'ts-morph';

function importedBindingName(declaration: TypeScriptMorphNode): TypeScriptMorphNode | undefined {
    const specifier = declaration.asKind(SyntaxKind.ImportSpecifier);
    if (specifier !== undefined) {
        return specifier.getAliasNode() ?? specifier.getNameNode();
    }
    return declaration.asKind(SyntaxKind.ImportClause)?.getDefaultImport() ??
        declaration.asKind(SyntaxKind.NamespaceImport)?.getNameNode();
}

export function bindingName(declaration: TypeScriptMorphNode): TypeScriptMorphNode | undefined {
    return TypeScriptMorphNode.isVariableDeclaration(declaration)
        ? declaration.getNameNode()
        : importedBindingName(declaration);
}
