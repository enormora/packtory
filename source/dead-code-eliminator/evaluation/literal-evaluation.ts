import { Node as TypeScriptMorphNode, type ClassExpression, type Expression } from 'ts-morph';
import { hasClassImpurity } from '../class-purity.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluated, numericLiteralValue, type EvaluatedValue } from './primitive-value.ts';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { evaluateTemplate } from './template-evaluation.ts';
import { evaluateComputedKey } from './property-evaluation.ts';

function isOpaqueValueLiteral(expression: Expression): boolean {
    return TypeScriptMorphNode.isRegularExpressionLiteral(expression) ||
        TypeScriptMorphNode.isFunctionExpression(expression) || TypeScriptMorphNode.isArrowFunction(expression);
}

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

function classExpressionValue(expression: ClassExpression, context: EvaluationContext): AbstractValue | undefined {
    const impure = hasClassImpurity(
        expression,
        function (candidate) {
            return context.evaluate(candidate, context) !== undefined;
        },
        function (key) {
            return evaluateComputedKey(key, context);
        }
    );
    return impure ? undefined : opaqueResult('value');
}

export function evaluateLiteral(expression: Expression, context: EvaluationContext): AbstractValue | undefined {
    if (TypeScriptMorphNode.isTemplateExpression(expression)) {
        return evaluateTemplate(expression, context);
    }
    if (TypeScriptMorphNode.isClassExpression(expression)) {
        return classExpressionValue(expression, context);
    }
    return isOpaqueValueLiteral(expression) ? opaqueResult('value') : literalValue(expression);
}
