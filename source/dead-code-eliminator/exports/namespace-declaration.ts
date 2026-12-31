import { Node as TypeScriptMorphNode, type VariableDeclaration } from 'ts-morph';
import { importBindingOf, type ImportBinding } from '../import-binding.ts';

export type NamespaceDeclaration = ImportBinding | VariableDeclaration;

export function namespaceDeclarationOf(node: TypeScriptMorphNode | undefined): NamespaceDeclaration | undefined {
    return TypeScriptMorphNode.isVariableDeclaration(node) ? node : importBindingOf(node);
}
