import type {
    ClassExpression
} from 'ts-morph';
import { hasClassImpurity } from '../class-purity.ts';
import {
    opaqueResult,
    type AbstractValue,
    type ClassNode,
    type ClassResult
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluateComputedKey } from './property-key-evaluation.ts';
import { classParent, createClassObject } from './class-object.ts';
import { defineMethod, initializeStaticMember } from './class-member-definition.ts';

export function evaluateClassValue(node: ClassNode, context: EvaluationContext): ClassResult | undefined {
    const parent = node.getDecorators().length === 0 ? classParent(node, context) : undefined;
    if (parent === undefined) {
        return undefined;
    }
    const body = createClassObject(node, parent, context);
    const members = node.getMembers();
    const defined = members.every(function (member) {
        return defineMethod(member, body);
    }) && members.every(function (member) {
        return initializeStaticMember(member, body);
    });
    return defined ? body.value : undefined;
}

function classExpressionShape(expression: ClassExpression, context: EvaluationContext): AbstractValue | undefined {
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

export function classExpressionValue(
    expression: ClassExpression,
    context: EvaluationContext
): AbstractValue | undefined {
    return evaluateClassValue(expression, context) ?? classExpressionShape(expression, context);
}
