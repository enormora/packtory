import { SyntaxKind } from 'ts-morph';
import {
    isCoercionSafe,
    isOpaqueResult,
    isPrimitiveResult,
    objectOfResult,
    opaqueResult,
    type AbstractValue
} from './abstract-value.ts';
import {
    evaluatePrimitiveBinary,
    evaluatePrimitiveUnary
} from './primitive-operators.ts';
import { evaluated } from './primitive-value.ts';
import { distributedPairResult, distributedResult } from './value-distribution.ts';
import { truthinessOf } from './value-outcome.ts';
import { strictlyEqualResults } from './value-equality.ts';
import { bigintOverflowIsNonzeroAndEffectFree } from './bigint-operators.ts';

function oversizedBigIntResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    return bigintOverflowIsNonzeroAndEffectFree(operator, left.value, right.value)
        ? opaqueResult('oversized-bigint')
        : undefined;
}

function isCoercingUnaryOperator(operator: SyntaxKind): boolean {
    return [ SyntaxKind.MinusToken, SyntaxKind.PlusToken, SyntaxKind.TildeToken ].includes(operator);
}

function negationResult(operand: AbstractValue): AbstractValue {
    const truthy = truthinessOf(operand);
    return truthy === undefined ? opaqueResult('primitive') : evaluated(!truthy);
}

function opaqueUnaryResult(operator: SyntaxKind, operand: AbstractValue): AbstractValue | undefined {
    return isCoercionSafe(operand) && isCoercingUnaryOperator(operator) ? opaqueResult('primitive') : undefined;
}

function singleUnaryResult(operator: SyntaxKind, operand: AbstractValue): AbstractValue | undefined {
    if (operator === SyntaxKind.ExclamationToken) {
        return negationResult(operand);
    }
    if (isOpaqueResult(operand)) {
        return opaqueUnaryResult(operator, operand);
    }
    return isPrimitiveResult(operand) ? evaluatePrimitiveUnary(operator, operand.value) : undefined;
}

export function evaluateAbstractUnary(operator: SyntaxKind, operand: AbstractValue): AbstractValue | undefined {
    return distributedResult(operand, function (alternative) {
        return singleUnaryResult(operator, alternative);
    });
}

function strictEqualityResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue {
    const equal = strictlyEqualResults(left, right);
    if (equal === undefined) {
        return opaqueResult('primitive');
    }
    return evaluated(operator === SyntaxKind.EqualsEqualsEqualsToken ? equal : !equal);
}

function isPrimitiveCoercingOperator(operator: SyntaxKind): boolean {
    return [
        SyntaxKind.LessThanToken,
        SyntaxKind.GreaterThanToken,
        SyntaxKind.LessThanEqualsToken,
        SyntaxKind.GreaterThanEqualsToken,
        SyntaxKind.EqualsEqualsToken,
        SyntaxKind.ExclamationEqualsToken,
        SyntaxKind.PlusToken,
        SyntaxKind.MinusToken,
        SyntaxKind.AsteriskToken,
        SyntaxKind.AsteriskAsteriskToken,
        SyntaxKind.SlashToken,
        SyntaxKind.PercentToken,
        SyntaxKind.LessThanLessThanToken,
        SyntaxKind.GreaterThanGreaterThanToken,
        SyntaxKind.GreaterThanGreaterThanGreaterThanToken,
        SyntaxKind.AmpersandToken,
        SyntaxKind.BarToken,
        SyntaxKind.CaretToken
    ]
        .includes(operator);
}

function coercedPrimitiveResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    return isCoercionSafe(left) && isCoercionSafe(right) && isPrimitiveCoercingOperator(operator)
        ? opaqueResult('primitive')
        : undefined;
}

function isNullishPrimitive(result: AbstractValue): boolean {
    return isPrimitiveResult(result) && (result.value === null || result.value === undefined);
}

function comparesObjectWithNullish(left: AbstractValue, right: AbstractValue): boolean {
    return isNullishPrimitive(left) && objectOfResult(right) !== undefined ||
        isNullishPrimitive(right) && objectOfResult(left) !== undefined;
}

function looseNullishEqualityResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    const isLooseEquality = operator === SyntaxKind.EqualsEqualsToken || operator === SyntaxKind.ExclamationEqualsToken;
    return isLooseEquality && comparesObjectWithNullish(left, right)
        ? evaluated(operator === SyntaxKind.ExclamationEqualsToken)
        : undefined;
}

function primitiveBinaryResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    return isPrimitiveResult(left) && isPrimitiveResult(right)
        ? evaluatePrimitiveBinary(operator, left.value, right.value)
        : undefined;
}

function singleBinaryResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    if (operator === SyntaxKind.EqualsEqualsEqualsToken || operator === SyntaxKind.ExclamationEqualsEqualsToken) {
        return strictEqualityResult(operator, left, right);
    }
    return looseNullishEqualityResult(operator, left, right) ??
        primitiveBinaryResult(operator, left, right) ??
        oversizedBigIntResult(operator, left, right) ??
        coercedPrimitiveResult(operator, left, right);
}

export function evaluateAbstractBinary(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    if (operator === SyntaxKind.CommaToken) {
        return right;
    }
    return distributedPairResult(left, right, function (leftAlternative, rightAlternative) {
        return singleBinaryResult(operator, leftAlternative, rightAlternative);
    });
}
