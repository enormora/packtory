import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Expression,
    type ObjectLiteralElementLike,
    type ClassDeclaration
} from 'ts-morph';
import { shortCircuitOperators } from '../syntax-kind-sets.ts';

export type UnusedValueEffect = Expression | ObjectLiteralElementLike;

export type UnusedValueResolver = (
    expression: ClassDeclaration | Expression
) => readonly UnusedValueEffect[] | undefined;

export function unusedSequenceEffects(
    expression: Expression,
    resolveUnused: UnusedValueResolver
): readonly UnusedValueEffect[] | undefined {
    if (
        !TypeScriptMorphNode.isBinaryExpression(expression) ||
        expression.getOperatorToken().getKind() !== SyntaxKind.CommaToken
    ) {
        return undefined;
    }
    const left = expression.getLeft();
    const right = expression.getRight();
    return [ ...resolveUnused(left) ?? [ left ], ...resolveUnused(right) ?? [ right ] ];
}

export function unusedLogicalEffects(
    expression: Expression,
    resolveUnused: UnusedValueResolver
): readonly UnusedValueEffect[] | undefined {
    if (
        !TypeScriptMorphNode.isBinaryExpression(expression) ||
        !shortCircuitOperators.has(expression.getOperatorToken().getKind())
    ) {
        return undefined;
    }
    const left = expression.getLeft();
    return resolveUnused(expression.getRight())?.length === 0 ? resolveUnused(left) ?? [ left ] : undefined;
}

export function unusedUnaryEffects(
    expression: Expression,
    resolveUnused: UnusedValueResolver
): readonly UnusedValueEffect[] | undefined {
    if (TypeScriptMorphNode.isVoidExpression(expression)) {
        const operand = expression.getExpression();
        return resolveUnused(operand) ?? [ operand ];
    }
    if (
        TypeScriptMorphNode.isPrefixUnaryExpression(expression) &&
        expression.getOperatorToken() === SyntaxKind.ExclamationToken
    ) {
        const operand = expression.getOperand();
        return resolveUnused(operand) ?? [ operand ];
    }
    return undefined;
}
