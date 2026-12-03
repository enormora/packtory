import { SyntaxKind } from 'ts-morph';
import {
    isCoercionSafe,
    isOpaqueResult,
    isPrimitiveResult,
    opaqueResult,
    strictlyEqualResults,
    truthinessOf,
    type AbstractValue,
    type OpaqueResult
} from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import {
    bigintOverflowIsNonzeroAndEffectFree,
    evaluatePrimitiveBinary,
    evaluatePrimitiveUnary
} from './primitive-operators.ts';

function oversizedBigIntResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): OpaqueResult | undefined {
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

export function evaluateAbstractUnary(operator: SyntaxKind, operand: AbstractValue): AbstractValue | undefined {
    if (operator === SyntaxKind.ExclamationToken) {
        return negationResult(operand);
    }
    if (isOpaqueResult(operand)) {
        return opaqueUnaryResult(operator, operand);
    }
    return isPrimitiveResult(operand) ? evaluatePrimitiveUnary(operator, operand.value) : undefined;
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

export function evaluateAbstractBinary(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    if (operator === SyntaxKind.CommaToken) {
        return right;
    }
    if (operator === SyntaxKind.EqualsEqualsEqualsToken || operator === SyntaxKind.ExclamationEqualsEqualsToken) {
        return strictEqualityResult(operator, left, right);
    }
    return evaluatePrimitiveBinary(operator, left.value, right.value) ??
        oversizedBigIntResult(operator, left, right) ??
        coercedPrimitiveResult(operator, left, right);
}
