import { Node as TypeScriptMorphNode, type Expression } from 'ts-morph';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluated, numericLiteralValue, type EvaluatedValue } from './primitive-value.ts';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createClosureValue } from './function-object.ts';
import { classExpressionValue } from './class-value.ts';
import { evaluateTemplate } from './template-evaluation.ts';

function keywordLiteralValue(expression: Expression): EvaluatedValue | undefined {
    if (TypeScriptMorphNode.isTrueLiteral(expression)) {
        return evaluated(true);
    }
    if (TypeScriptMorphNode.isFalseLiteral(expression)) {
        return evaluated(false);
    }
    return TypeScriptMorphNode.isNullLiteral(expression) ? evaluated(null) : undefined;
}

function literalValue(expression: Expression): EvaluatedValue | undefined {
    if (TypeScriptMorphNode.isBigIntLiteral(expression)) {
        return evaluated(BigInt(expression.compilerNode.text.slice(0, -1)));
    }
    if (TypeScriptMorphNode.isNumericLiteral(expression)) {
        return evaluated(numericLiteralValue(expression));
    }
    if (
        TypeScriptMorphNode.isStringLiteral(expression) ||
        TypeScriptMorphNode.isNoSubstitutionTemplateLiteral(expression)
    ) {
        return evaluated(expression.getLiteralValue());
    }
    return keywordLiteralValue(expression);
}

function functionScopedValue(expression: Expression, context: EvaluationContext): AbstractValue | undefined {
    if (TypeScriptMorphNode.isFunctionExpression(expression) || TypeScriptMorphNode.isArrowFunction(expression)) {
        return createClosureValue(expression, context.locals, context.thisValue, context.allocation);
    }
    if (TypeScriptMorphNode.isThisExpression(expression)) {
        return context.thisValue;
    }
    return TypeScriptMorphNode.isRegularExpressionLiteral(expression) ? opaqueResult('value') : undefined;
}

export function evaluateLiteral(expression: Expression, context: EvaluationContext): AbstractValue | undefined {
    if (TypeScriptMorphNode.isTemplateExpression(expression)) {
        return evaluateTemplate(expression, context);
    }
    if (TypeScriptMorphNode.isClassExpression(expression)) {
        return classExpressionValue(expression, context);
    }
    return functionScopedValue(expression, context) ?? literalValue(expression);
}
