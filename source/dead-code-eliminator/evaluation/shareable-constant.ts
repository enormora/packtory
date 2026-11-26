import { Node as TypeScriptMorphNode, type Expression, type Identifier, type VariableDeclaration } from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { isRecordResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { bindingIsMutated } from './binding-mutation.ts';
import { constantArrayStaysIterable, constantObjectStaysSpreadSafe } from './constant-shape.ts';

export function objectLiteralIsSpreadSafe(initializer: Expression): boolean {
    return TypeScriptMorphNode.isObjectLiteralExpression(initializer) &&
        initializer.getProperties().every(function (property) {
            return !TypeScriptMorphNode.isGetAccessorDeclaration(property) &&
                !TypeScriptMorphNode.isSetAccessorDeclaration(property);
        });
}

function recordShape(name: Identifier, initializer: Expression): AbstractValue {
    if (TypeScriptMorphNode.isArrayLiteralExpression(initializer) && constantArrayStaysIterable(name)) {
        return opaqueResult('array');
    }
    const spreadSafe = objectLiteralIsSpreadSafe(initializer) && constantObjectStaysSpreadSafe(name);
    return opaqueResult(spreadSafe ? 'object' : 'value');
}

export function shareableConstantValue(
    declaration: VariableDeclaration,
    initializer: Expression,
    value: AbstractValue | undefined
): AbstractValue | undefined {
    const name = declaration.getNameNode();
    if (value === undefined || !TypeScriptMorphNode.isIdentifier(name)) {
        return value;
    }
    if (bindingIsMutated(name)) {
        return opaqueResult('value');
    }
    return isRecordResult(value) && value.value.mutable
        ? recordShape(name, unwrapExpression(initializer))
        : value;
}
