import { Node as TypeScriptMorphNode, type Expression } from 'ts-morph';

export type ClassPropertyKeyResolver = (expression: Expression) => string | undefined;

type ComputedClassKey = { readonly expression: Expression; readonly isStatic: boolean; };

export function computedClassKey(member: TypeScriptMorphNode): ComputedClassKey | undefined {
    if (
        !TypeScriptMorphNode.isMethodDeclaration(member) &&
        !TypeScriptMorphNode.isPropertyDeclaration(member) &&
        !TypeScriptMorphNode.isGetAccessorDeclaration(member) &&
        !TypeScriptMorphNode.isSetAccessorDeclaration(member)
    ) {
        return undefined;
    }
    const name = member.getNameNode();
    return TypeScriptMorphNode.isComputedPropertyName(name)
        ? { expression: name.getExpression(), isStatic: member.isStatic() }
        : undefined;
}

function computedClassKeyIsImpure(
    expression: Expression,
    isStatic: boolean,
    propertyKeyFor: ClassPropertyKeyResolver
): boolean {
    const key = propertyKeyFor(expression);
    return key === undefined || isStatic && key === 'prototype';
}

export function memberHasImpureComputedName(
    member: TypeScriptMorphNode,
    propertyKeyFor: ClassPropertyKeyResolver
): boolean {
    const key = computedClassKey(member);
    return key !== undefined && computedClassKeyIsImpure(key.expression, key.isStatic, propertyKeyFor);
}
