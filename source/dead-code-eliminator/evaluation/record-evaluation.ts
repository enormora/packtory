import {
    Node as TypeScriptMorphNode,
    type Expression,
    type NewExpression,
    type ObjectLiteralExpression
} from 'ts-morph';
import { constant } from 'remeda';
import {
    isSpreadSafeObjectResult,
    nullishOf,
    opaqueResult,
    type AbstractValue,
    type EvaluationReference
} from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import { maximumEvaluationDepth, type EvaluationContext } from './evaluation-context.ts';
import { evaluateMemberAccess, type MemberAccess } from './property-key-evaluation.ts';
import { evaluateConstructionEffects } from './construction-evaluation.ts';
import { nonLocalConstructionIsEffectFree } from './intrinsic-construction.ts';
import { createOrdinaryRecord, propertyReference } from './object-model.ts';
import { defineMember, evaluateRecordLayout, type MemberEntry } from './record-entries.ts';

function spreadObjectShape(members: readonly MemberEntry[]): AbstractValue | undefined {
    const safe = members.every(function (entry) {
        return entry.kind !== 'spread' || isSpreadSafeObjectResult(entry.value);
    });
    const hasAccessors = members.some(function isAccessorEntry(entry) {
        return entry.kind === 'getter' || entry.kind === 'setter';
    });
    if (!safe) {
        return undefined;
    }
    return opaqueResult(hasAccessors ? 'value' : 'object');
}

function allocateRecord(object: ObjectLiteralExpression, context: EvaluationContext): AbstractValue | undefined {
    if (context.depth >= maximumEvaluationDepth) {
        return undefined;
    }
    const local = { ...context, depth: context.depth + 1 };
    const layout = evaluateRecordLayout(object, local);
    if (layout === undefined || layout.prototype === 'invalid') {
        return undefined;
    }
    const record = createOrdinaryRecord(context.allocation, layout.prototype);
    const complete = layout.members.every(function (entry) {
        return defineMember(record, entry, object, local);
    });
    return complete ? { value: record } : spreadObjectShape(layout.members);
}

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

function constructionValue(expression: NewExpression, context: EvaluationContext): AbstractValue | undefined {
    const effectFree = evaluateConstructionEffects(expression, context) ||
        nonLocalConstructionIsEffectFree(expression, context);
    return effectFree ? { value: createOrdinaryRecord(context.allocation, 'unknown') } : undefined;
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
