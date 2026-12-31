import {
    Node as TypeScriptMorphNode,
    type Expression
} from 'ts-morph';
import { constant } from 'remeda';
import type {
    AbstractValue,
    EvaluationReference
} from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluateMemberAccess, type MemberAccess } from './property-key-evaluation.ts';
import { constructionValue } from './construction-value.ts';
import { propertyReference } from './object-model.ts';
import { nullishOf } from './value-outcome.ts';
import { allocateRecord } from './record-allocation.ts';

function shortCircuitedReference(access: MemberAccess): EvaluationReference | undefined {
    return access.optional && nullishOf(access.receiver) === true
        ? { value: evaluated(undefined), assign: constant(undefined) }
        : undefined;
}

export function recordPropertyReference(
    expression: Expression,
    context: EvaluationContext
): EvaluationReference | undefined {
    const access = evaluateMemberAccess(expression, context);
    if (access === undefined) {
        return undefined;
    }
    return shortCircuitedReference(access) ??
        propertyReference(access.receiver, access.key, expression, context);
}

export function evaluateRecordExpression(
    expression: Expression,
    context: EvaluationContext
): AbstractValue | undefined {
    if (TypeScriptMorphNode.isNewExpression(expression)) {
        return constructionValue(expression, context);
    }
    return TypeScriptMorphNode.isObjectLiteralExpression(expression)
        ? allocateRecord(expression, context)
        : recordPropertyReference(expression, context)?.value;
}
