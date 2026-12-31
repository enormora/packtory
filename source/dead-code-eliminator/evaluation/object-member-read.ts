import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Expression,
    type GetAccessorDeclaration,
    type MethodDeclaration,
    type SetAccessorDeclaration,
    type Node as TypeScriptMorphNodeType
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { staticPropertyName } from '../liveness/object-data-shape.ts';
import type { PrimitiveEvaluator } from './constant-evaluation.ts';
import { propertyValue, getterValue, type UnknownPropertyValue, type PropertyValue } from './getter-value.ts';

type ObjectMethod = GetAccessorDeclaration | MethodDeclaration | SetAccessorDeclaration;

export type PureObjectPropertyRead = {
    readonly getIsPure: true;
    readonly value: PropertyValue;
};

type ImpureObjectPropertyRead = {
    readonly getIsPure: false;
    readonly value: UnknownPropertyValue;
};

export type ObjectPropertyRead = ImpureObjectPropertyRead | PureObjectPropertyRead;

type ShapeField = {
    readonly type: 'field';
    readonly key: string;
    readonly read: ObjectPropertyRead;
    readonly creationIsPure: boolean;
};

type ShapeEntry = ShapeField | { readonly type: 'null-prototype'; };

function dataEntry(key: string, expression: Expression, evaluate: PrimitiveEvaluator): ShapeEntry | undefined {
    if (key === '__proto__') {
        return unwrapExpression(expression).getKind() === SyntaxKind.NullKeyword
            ? { type: 'null-prototype' }
            : undefined;
    }
    const value = propertyValue(expression, evaluate);
    return { type: 'field', key, read: { getIsPure: true, value }, creationIsPure: value.type !== 'unknown' };
}

function readObjectMember(member: ObjectMethod, evaluate: PrimitiveEvaluator): ObjectPropertyRead {
    if (TypeScriptMorphNode.isGetAccessorDeclaration(member)) {
        const value = getterValue(member, evaluate);
        if (value.type === 'unknown') {
            return { getIsPure: false, value };
        }
        return { getIsPure: true, value };
    }
    const value: PropertyValue = TypeScriptMorphNode.isMethodDeclaration(member)
        ? { type: 'defined' }
        : { type: 'value', value: undefined };
    return { getIsPure: true, value };
}

function memberEntry(member: ObjectMethod, evaluate: PrimitiveEvaluator): ShapeEntry | undefined {
    const key = staticPropertyName(member.getNameNode());
    if (key === undefined) {
        return undefined;
    }
    return { type: 'field', key, read: readObjectMember(member, evaluate), creationIsPure: true };
}

export function shapeEntry(property: TypeScriptMorphNodeType, evaluate: PrimitiveEvaluator): ShapeEntry | undefined {
    if (TypeScriptMorphNode.isPropertyAssignment(property)) {
        const key = staticPropertyName(property.getNameNode());
        return key === undefined ? undefined : dataEntry(key, property.getInitializerOrThrow(), evaluate);
    }
    if (
        TypeScriptMorphNode.isMethodDeclaration(property) || TypeScriptMorphNode.isSetAccessorDeclaration(property) ||
        TypeScriptMorphNode.isGetAccessorDeclaration(property)
    ) {
        return memberEntry(property, evaluate);
    }
    return undefined;
}
