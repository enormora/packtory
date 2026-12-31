import { Node as TypeScriptMorphNode, type StringLiteral } from 'ts-morph';
import type { BindingName } from '../binding-name.ts';
import type { NamespaceDeclaration } from './namespace-declaration.ts';

export function bindingName(declaration: NamespaceDeclaration): BindingName | StringLiteral | undefined {
    if (TypeScriptMorphNode.isImportClause(declaration)) {
        return declaration.getDefaultImport();
    }
    return TypeScriptMorphNode.isImportSpecifier(declaration)
        ? declaration.getAliasNode() ?? declaration.getNameNode()
        : declaration.getNameNode();
}
