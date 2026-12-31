import { Node as TypeScriptMorphNode, type Expression, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import type { AbstractValue } from './abstract-value.ts';
import { packageInterpretationValue } from './package-interpretation.ts';
import { expressionValue } from './expression-value.ts';

const unknownExpressions = new WeakMap<EvaluationContext, WeakSet<Expression>>();

function evaluateWithPackageFallback(node: Expression, context: EvaluationContext): AbstractValue | undefined {
    const value = expressionValue(node, context) ?? packageInterpretationValue(node, context, expressionValue);
    if (value === undefined) {
        const expressions = unknownExpressions.get(context) ?? new WeakSet<Expression>();
        expressions.add(node);
        unknownExpressions.set(context, expressions);
    }
    return value;
}

export function evaluateExpression(
    expression: TypeScriptMorphNodeType,
    context: EvaluationContext
): AbstractValue | undefined {
    if (!context.consume() || !TypeScriptMorphNode.isExpression(expression)) {
        return undefined;
    }
    const node = unwrapExpression(expression);
    if (unknownExpressions.get(context)?.has(node) === true) {
        return undefined;
    }
    return evaluateWithPackageFallback(node, context);
}
