import { Node as TypeScriptMorphNode, type Expression } from 'ts-morph';
import { staticPropertyName } from '../liveness/builder-return.ts';
import { isPrimitiveResult, isRecordResult, type AbstractValue, type EvaluationReference } from './abstract-value.ts';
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

function propertyReference(
    receiver: AbstractValue | undefined,
    key: string | undefined
): EvaluationReference | undefined {
    if (key === undefined || receiver === undefined || !isRecordResult(receiver)) {
        return undefined;
    }
    return receiver.value.propertyReference(key);
}

export function recordPropertyReference(
    expression: Expression,
    context: EvaluationContext
): EvaluationReference | undefined {
    if (TypeScriptMorphNode.isPropertyAccessExpression(expression)) {
        return propertyReference(
            context.evaluate(expression.getExpression(), context),
            staticPropertyName(expression.getNameNode())
        );
    }
    if (TypeScriptMorphNode.isElementAccessExpression(expression)) {
        const key = expression.getArgumentExpressionOrThrow();
        return propertyReference(
            context.evaluate(expression.getExpression(), context),
            evaluateComputedKey(key, context)
        );
    }
    return undefined;
}
