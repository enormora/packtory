import {
    Node as TypeScriptMorphNode,
    type Expression,
    type ObjectLiteralExpression,
    type ObjectLiteralElementLike,
    type NewExpression
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { ClassPropertyKeyResolver } from '../computed-class-key.ts';
import { hasClassImpurity } from '../class-purity.ts';
import type { ExpressionPurityChecker } from '../imported-expression-origin.ts';
import type { UnusedValueEffect, UnusedValueResolver } from './unused-operand-effects.ts';
import { resolveLocalConstruction } from './construction-target.ts';

function propertyInitializer(property: ObjectLiteralElementLike): Expression | undefined {
    if (TypeScriptMorphNode.isPropertyAssignment(property)) {
        return property.getInitializerOrThrow();
    }
    return TypeScriptMorphNode.isShorthandPropertyAssignment(property) ? property.getNameNode() : undefined;
}

function unusedInitializerEffects(
    property: ObjectLiteralElementLike,
    resolveUnused: UnusedValueResolver
): readonly UnusedValueEffect[] {
    const value = propertyInitializer(property);
    if (value === undefined) {
        return [];
    }
    const effects = resolveUnused(value) ?? [ value ];
    return TypeScriptMorphNode.isClassExpression(unwrapExpression(value)) && effects.length > 0
        ? [ property ]
        : effects;
}

function unusedPropertyEffects(
    property: ObjectLiteralElementLike,
    resolveUnused: UnusedValueResolver,
    propertyKeyFor: ClassPropertyKeyResolver
): readonly UnusedValueEffect[] {
    if (TypeScriptMorphNode.isSpreadAssignment(property)) {
        return [ property ];
    }
    const name = property.getNameNode();
    if (TypeScriptMorphNode.isComputedPropertyName(name) && propertyKeyFor(name.getExpression()) === undefined) {
        return [ property ];
    }
    return unusedInitializerEffects(property, resolveUnused);
}

export function unusedObjectEffects(
    object: ObjectLiteralExpression,
    resolveUnused: UnusedValueResolver,
    propertyKeyFor: ClassPropertyKeyResolver
): readonly UnusedValueEffect[] | undefined {
    const properties = object.getProperties();
    const effects = properties.flatMap(function (property) {
        return unusedPropertyEffects(property, resolveUnused, propertyKeyFor);
    });
    return properties.length === 1 && effects[0] === properties[0] ? undefined : effects;
}

export function unusedConstructionEffects(
    expression: NewExpression,
    isPure: ExpressionPurityChecker,
    propertyKeyFor: ClassPropertyKeyResolver
): readonly Expression[] | undefined {
    const construction = resolveLocalConstruction(expression);
    if (construction === undefined) {
        return undefined;
    }
    const { definition } = construction;
    return [
        ...definition !== undefined && hasClassImpurity(definition, isPure, propertyKeyFor) ? [ definition ] : [],
        ...construction.arguments
    ];
}
