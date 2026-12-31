import { Node as TypeScriptMorphNode, type Node as TypeScriptMorphNodeType } from 'ts-morph';

export function declarationOf(node: TypeScriptMorphNodeType): TypeScriptMorphNodeType | undefined {
    const parent = node.getParent();
    const symbol = TypeScriptMorphNode.isShorthandPropertyAssignment(parent)
        ? parent.getValueSymbol()
        : node.getSymbol();
    const declarations = (symbol?.getDeclarations() ?? []).filter(function isBindingDeclaration(declaration) {
        return !TypeScriptMorphNode.isExpression(declaration);
    });
    return declarations.length === 1 ? declarations[0] : undefined;
}
