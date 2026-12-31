import {
    Node as TypeScriptMorphNode,
    type ElementAccessExpression,
    type Expression,
    type PropertyAccessExpression
} from 'ts-morph';
import { staticPropertyName } from '../liveness/object-data-shape.ts';
import { isIntrinsicResult, isPrimitiveResult, type AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { wellKnownSymbolKey } from './global-path.ts';

export function propertyKeyOf(value: AbstractValue): string | undefined {
    if (isPrimitiveResult(value)) {
        return String(value.value);
    }
    return isIntrinsicResult(value) ? wellKnownSymbolKey(value.value.intrinsic.split('.')) : undefined;
}

export function evaluateComputedKey(expression: Expression, context: EvaluationContext): string | undefined {
    const result = context.evaluate(expression, context);
    const key = result === undefined ? undefined : propertyKeyOf(result);
    if (key !== undefined) {
        return key;
    }
    const imported = evaluationEnvironmentOf(expression.getSourceFile()).readImportedConstant(expression);
    return imported === undefined ? undefined : String(imported.value);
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
    if (
        TypeScriptMorphNode.isPropertyAccessExpression(expression) ||
        TypeScriptMorphNode.isElementAccessExpression(expression)
    ) {
        return expression;
    }
    return undefined;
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
