import { Node as TypeScriptMorphNode, SyntaxKind, type Expression } from 'ts-morph';
import { hasTypeAncestor } from '../../source-transformation/type-ancestors.composition.ts';
import { expressionIsWriteTarget, expressionNeedsReference } from './expression-write.ts';

function parentReadsValue(parent: TypeScriptMorphNode): boolean {
    return [
        SyntaxKind.BinaryExpression,
        SyntaxKind.ConditionalExpression,
        SyntaxKind.PrefixUnaryExpression,
        SyntaxKind.PostfixUnaryExpression,
        SyntaxKind.ParenthesizedExpression,
        SyntaxKind.ReturnStatement,
        SyntaxKind.ThrowStatement,
        SyntaxKind.ExpressionStatement,
        SyntaxKind.AwaitExpression,
        SyntaxKind.YieldExpression,
        SyntaxKind.VoidExpression,
        SyntaxKind.TypeOfExpression,
        SyntaxKind.SpreadElement,
        SyntaxKind.SpreadAssignment,
        SyntaxKind.ComputedPropertyName,
        SyntaxKind.ArrayLiteralExpression
    ]
        .includes(parent.getKind());
}

function parentUsesAsValue(parent: TypeScriptMorphNode, expression: Expression): boolean {
    if (TypeScriptMorphNode.isArgumented(parent)) {
        return parent.getArguments().includes(expression);
    }
    if (TypeScriptMorphNode.isInitializerExpressionGetable(parent)) {
        return parent.getInitializer() === expression;
    }
    if (TypeScriptMorphNode.isElementAccessExpression(parent)) {
        return true;
    }
    if (TypeScriptMorphNode.isForStatement(parent)) {
        return [ parent.getInitializer(), parent.getCondition(), parent.getIncrementor() ].includes(expression);
    }
    return false;
}

function valuePosition(expression: Expression): boolean {
    const parent = expression.getParentOrThrow();
    if (TypeScriptMorphNode.isArrowFunction(parent)) {
        return true;
    }
    const hasExpression = TypeScriptMorphNode.isExpressioned(parent) ||
        TypeScriptMorphNode.isLeftHandSideExpressioned(parent);
    return parentReadsValue(parent) ||
        hasExpression && parent.getExpression() === expression ||
        parentUsesAsValue(parent, expression);
}

export function expressionIsValueRead(expression: Expression): boolean {
    return !hasTypeAncestor(expression) &&
        valuePosition(expression) && !expressionIsWriteTarget(expression) && !expressionNeedsReference(expression);
}
