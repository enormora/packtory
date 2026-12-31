import {
    Node as TypeScriptMorphNode,
    type Node as TypeScriptMorphNodeType,
    SyntaxKind,
    type Identifier,
    type Symbol as TypeScriptMorphSymbol
} from 'ts-morph';
import { identifierOf } from './binding-name.ts';

function valueSymbolAt(reference: Identifier): TypeScriptMorphSymbol | undefined {
    const parent = reference.getParent();
    if (TypeScriptMorphNode.isShorthandPropertyAssignment(parent)) {
        return parent.getValueSymbol();
    }
    return TypeScriptMorphNode.isExportSpecifier(parent) ? parent.getLocalTargetSymbol() : reference.getSymbol();
}

export function referenceMayUseBinding(
    reference: TypeScriptMorphNodeType,
    declaration: TypeScriptMorphNodeType
): boolean {
    if (!TypeScriptMorphNode.isIdentifier(reference)) {
        return true;
    }
    const symbol = valueSymbolAt(reference);
    if (symbol === undefined) {
        return true;
    }
    return symbol.getDeclarations().includes(declaration) ||
        symbol.getAliasedSymbol()?.getDeclarations().includes(declaration) === true;
}

function declaredBindingName(node: TypeScriptMorphNodeType | undefined): TypeScriptMorphNodeType | undefined {
    return TypeScriptMorphNode.isVariableDeclaration(node) || TypeScriptMorphNode.isFunctionDeclaration(node)
        ? node.getNameNode()
        : node?.asKind(SyntaxKind.NamespaceImport)?.getNameNode();
}

export function referenceDeclaresBinding(reference: TypeScriptMorphNodeType): boolean {
    return declaredBindingName(reference.getParent())?.getStart() === reference.getStart();
}

export function referenceAliasName(reference: TypeScriptMorphNodeType): Identifier | undefined {
    const parent = reference.getParent();
    if (
        !TypeScriptMorphNode.isVariableDeclaration(parent) ||
        parent.getInitializer()?.getStart() !== reference.getStart()
    ) {
        return undefined;
    }
    return identifierOf(parent.getNameNode());
}
