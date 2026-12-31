import {
    Node as TypeScriptMorphNode,
    type ClassExpression,
    type NewExpression,
    type PropertyDeclaration
} from 'ts-morph';
import { computedClassKey } from '../computed-class-key.ts';
import { primitiveResult } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { resolveLocalConstruction } from './construction-target.ts';

function evaluateMemberKey(member: TypeScriptMorphNode, context: EvaluationContext): boolean {
    const key = computedClassKey(member);
    if (key === undefined) {
        return true;
    }
    const value = primitiveResult(context.evaluate(key.expression, context));
    return value !== undefined && (!key.isStatic || String(value.value) !== 'prototype');
}

function evaluateStaticInitializer(field: PropertyDeclaration, context: EvaluationContext): boolean {
    const initializer = field.getInitializer();
    return initializer === undefined || context.evaluate(initializer, context) !== undefined;
}

function evaluateDefinition(definition: ClassExpression, context: EvaluationContext): boolean {
    const members = definition.getMembers();
    if (members.some(TypeScriptMorphNode.isClassStaticBlockDeclaration)) {
        return false;
    }
    return members.every(function (member) {
        return evaluateMemberKey(member, context);
    }) && members.filter(TypeScriptMorphNode.isPropertyDeclaration).every(function (field) {
        return evaluateStaticInitializer(field, context);
    });
}

export function evaluateConstructionEffects(expression: NewExpression, context: EvaluationContext): boolean {
    const construction = resolveLocalConstruction(expression);
    if (construction === undefined) {
        return false;
    }
    const local = { ...context, depth: context.depth + 1 };
    if (construction.definition !== undefined && !evaluateDefinition(construction.definition, local)) {
        return false;
    }
    return construction.arguments.every(function (argument) {
        return local.evaluate(argument, local) !== undefined;
    });
}
