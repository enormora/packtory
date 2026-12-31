import { Node as TypeScriptMorphNode, type Expression, type Identifier, type VariableDeclaration } from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { objectLiteralIsSpreadSafe } from '../liveness/object-data-shape.ts';
import { identifierOf } from '../binding-name.ts';
import { isRecordResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { constantArrayStaysIterable, constantObjectStaysSpreadSafe } from './constant-shape.ts';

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
    const name = identifierOf(declaration.getNameNode());
    if (value === undefined || name === undefined) {
        return value;
    }
    return isRecordResult(value) && value.value.mutable
        ? recordShape(name, unwrapExpression(initializer))
        : value;
}
