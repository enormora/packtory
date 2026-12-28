import { Node as TypeScriptMorphNode, type Statement } from 'ts-morph';

function runsLater(node: TypeScriptMorphNode): boolean {
    return TypeScriptMorphNode.isFunctionLikeDeclaration(node) || TypeScriptMorphNode.isFunctionExpression(node) ||
        TypeScriptMorphNode.isArrowFunction(node) || TypeScriptMorphNode.isClassLikeDeclarationBase(node);
}

export function loadTimeStatementOf(node: TypeScriptMorphNode): Statement | undefined {
    if (node.getFirstAncestor(runsLater) !== undefined) {
        return undefined;
    }
    return node.getSourceFile().getStatements().find(function containsNode(statement) {
        return statement.containsRange(node.getPos(), node.getEnd());
    });
}
