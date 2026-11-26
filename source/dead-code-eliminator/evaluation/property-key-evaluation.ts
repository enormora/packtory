import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ElementAccessExpression,
    type Expression,
    type PropertyAccessExpression
} from 'ts-morph';
import { staticPropertyName } from '../liveness/builder-return.ts';
import { isPrimitiveResult, type AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';

export function evaluateComputedKey(expression: Expression, context: EvaluationContext): string | undefined {
    const result = context.evaluate(expression, context);
    const key = result !== undefined && isPrimitiveResult(result)
        ? result
        : evaluationEnvironmentOf(expression.getSourceFile()).readImportedConstant(expression);
    return key === undefined ? undefined : String(key.value);
}

export function evaluatePropertyKey(name: TypeScriptMorphNode, context: EvaluationContext): string | undefined {
    return TypeScriptMorphNode.isComputedPropertyName(name)
        ? evaluateComputedKey(name.getExpression(), context)
        : staticPropertyName(name);
}

function memberAccessKey(
    expression: ElementAccessExpression | PropertyAccessExpression,
    context: EvaluationContext
): string | undefined {
    return TypeScriptMorphNode.isPropertyAccessExpression(expression)
        ? staticPropertyName(expression.getNameNode())
        : evaluateComputedKey(expression.getArgumentExpressionOrThrow(), context);
}

export type MemberAccess = { readonly receiver: AbstractValue; readonly key: string; readonly optional: boolean; };

function memberExpression(expression: Expression): ElementAccessExpression | PropertyAccessExpression | undefined {
    return expression.asKind(SyntaxKind.PropertyAccessExpression) ??
        expression.asKind(SyntaxKind.ElementAccessExpression);
}

export function evaluateMemberAccess(expression: Expression, context: EvaluationContext): MemberAccess | undefined {
    const member = memberExpression(expression);
    if (member === undefined) {
        return undefined;
    }
    const receiver = context.evaluate(member.getExpression(), context);
    if (receiver === undefined) {
        return undefined;
    }
    const key = memberAccessKey(member, context);
    return key === undefined ? undefined : { receiver, key, optional: member.hasQuestionDotToken() };
}
