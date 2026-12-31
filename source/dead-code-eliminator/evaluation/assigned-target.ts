import { Node as TypeScriptMorphNode, SyntaxKind, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import { isAssignmentOperator } from '../assignment-operator.ts';

function updatedOperand(node: TypeScriptMorphNodeType): TypeScriptMorphNodeType | undefined {
    if (TypeScriptMorphNode.isPrefixUnaryExpression(node) || TypeScriptMorphNode.isPostfixUnaryExpression(node)) {
        const operator = node.getOperatorToken();
        return operator === SyntaxKind.PlusPlusToken || operator === SyntaxKind.MinusMinusToken
            ? node.getOperand()
            : undefined;
    }
    return TypeScriptMorphNode.isDeleteExpression(node) ? node.getExpression() : undefined;
}

export function assignedTarget(node: TypeScriptMorphNodeType): TypeScriptMorphNodeType | undefined {
    if (TypeScriptMorphNode.isBinaryExpression(node) && isAssignmentOperator(node.getOperatorToken().getKind())) {
        return node.getLeft();
    }
    if (TypeScriptMorphNode.isForOfStatement(node) || TypeScriptMorphNode.isForInStatement(node)) {
        return node.getInitializer();
    }
    return updatedOperand(node);
}
