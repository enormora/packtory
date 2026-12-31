import {
    Node as TypeScriptMorphNode,
    type Expression,
    type GetAccessorDeclaration,
    type MethodDeclaration,
    type PropertyAssignment,
    type ShorthandPropertyAssignment,
    type SetAccessorDeclaration
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { pureLeafKinds } from '../syntax-kind-sets.ts';

type ObjectMethod = GetAccessorDeclaration | MethodDeclaration | SetAccessorDeclaration;

export type ObjectMember = ObjectMethod | PropertyAssignment | ShorthandPropertyAssignment;

type ReturnValuePurityChecker = (expression: Expression) => boolean;

function objectMember(property: TypeScriptMorphNode): ObjectMember | undefined {
    if (
        TypeScriptMorphNode.isPropertyAssignment(property) ||
        TypeScriptMorphNode.isMethodDeclaration(property) ||
        TypeScriptMorphNode.isGetAccessorDeclaration(property) ||
        TypeScriptMorphNode.isSetAccessorDeclaration(property)
    ) {
        return property;
    }
    return undefined;
}

function objectMemberCreationIsPure(property: TypeScriptMorphNode, recurse: ReturnValuePurityChecker): boolean {
    if (TypeScriptMorphNode.isShorthandPropertyAssignment(property)) {
        return recurse(property.getNameNode());
    }
    const member = objectMember(property);
    if (member === undefined || TypeScriptMorphNode.isComputedPropertyName(member.getNameNode())) {
        return false;
    }
    return !TypeScriptMorphNode.isPropertyAssignment(member) || recurse(member.getInitializerOrThrow());
}

function structureCreationIsPure(expression: Expression, recurse: ReturnValuePurityChecker): boolean {
    if (TypeScriptMorphNode.isObjectLiteralExpression(expression)) {
        return expression.getProperties().every(function (property) {
            return objectMemberCreationIsPure(property, recurse);
        });
    }
    if (TypeScriptMorphNode.isArrayLiteralExpression(expression)) {
        return expression.getElements().every(function (element) {
            return TypeScriptMorphNode.isOmittedExpression(element) || recurse(element);
        });
    }
    return false;
}

function readsParameter(expression: Expression, parameters: ReadonlySet<TypeScriptMorphNode>): boolean {
    if (!TypeScriptMorphNode.isIdentifier(expression)) {
        return false;
    }
    const parent = expression.getParent();
    const symbol = TypeScriptMorphNode.isShorthandPropertyAssignment(parent)
        ? parent.getValueSymbol()
        : expression.getSymbol();
    return symbol?.getDeclarations().some(function (declaration) {
        return parameters.has(declaration);
    }) === true;
}

export function returnCreationIsPure(expression: Expression, parameters: ReadonlySet<TypeScriptMorphNode>): boolean {
    const unwrapped = unwrapExpression(expression);
    return pureLeafKinds.has(unwrapped.getKind()) || readsParameter(unwrapped, parameters) ||
        structureCreationIsPure(unwrapped, function (candidate) {
            return returnCreationIsPure(candidate, parameters);
        });
}
