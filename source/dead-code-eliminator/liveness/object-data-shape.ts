import {
    Node as TypeScriptMorphNode,
    type Expression,
    type MethodDeclaration,
    type ObjectLiteralExpression,
    type PropertyAssignment,
    type ShorthandPropertyAssignment
} from 'ts-morph';
import { numericLiteralValue } from '../evaluation/primitive-value.ts';
import type { ObjectMember } from './returned-structure-purity.ts';

export function staticPropertyName(name: TypeScriptMorphNode): string | undefined {
    if (TypeScriptMorphNode.isBindingElement(name)) {
        return staticPropertyName(name.getPropertyNameNode() ?? name.getNameNode());
    }
    if (TypeScriptMorphNode.isIdentifier(name)) {
        return name.compilerNode.text;
    }
    if (TypeScriptMorphNode.isNumericLiteral(name)) {
        return String(numericLiteralValue(name));
    }
    return TypeScriptMorphNode.isStringLiteral(name)
        ? name.getLiteralValue()
        : undefined;
}

export function objectMemberName(member: ObjectMember): string {
    return staticPropertyName(member.getNameNode()) ?? member.getName();
}

export function objectLiteralIsSpreadSafe(initializer: Expression): boolean {
    return TypeScriptMorphNode.isObjectLiteralExpression(initializer) &&
        initializer.getProperties().every(function (property) {
            return !TypeScriptMorphNode.isGetAccessorDeclaration(property) &&
                !TypeScriptMorphNode.isSetAccessorDeclaration(property);
        });
}

function isStaticDataMember(
    property: TypeScriptMorphNode
): property is MethodDeclaration | PropertyAssignment | ShorthandPropertyAssignment {
    if (TypeScriptMorphNode.isShorthandPropertyAssignment(property)) {
        return true;
    }
    return (TypeScriptMorphNode.isPropertyAssignment(property) || TypeScriptMorphNode.isMethodDeclaration(property)) &&
        !TypeScriptMorphNode.isComputedPropertyName(property.getNameNode());
}

export function objectDataShapeIsKnown(object: ObjectLiteralExpression): boolean {
    const names = new Set<string>();
    return object.getProperties().every(function (property) {
        if (!isStaticDataMember(property)) {
            return false;
        }
        const name = objectMemberName(property);
        if (names.has(name)) {
            return false;
        }
        names.add(name);
        return true;
    });
}
