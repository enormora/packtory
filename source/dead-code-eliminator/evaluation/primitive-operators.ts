import { isString } from 'remeda';
import { SyntaxKind } from 'ts-morph';
import { evaluated, type EvaluatedValue, type PrimitiveValue } from './primitive-value.ts';
import { boundedBigInt, bigintArithmetic } from './bigint-operators.ts';
import { numberBinary } from './number-operators.ts';
import { relationalComparison, primitiveEquality } from './primitive-comparison.ts';

const maximumStringLength = 4096;

function primitiveText(value: PrimitiveValue): string | undefined {
    return typeof value === 'bigint' && boundedBigInt(value) === undefined ? undefined : String(value);
}

function concatenatePrimitives(left: PrimitiveValue, right: PrimitiveValue): EvaluatedValue | undefined {
    const leftText = primitiveText(left);
    const rightText = primitiveText(right);
    if (leftText === undefined || rightText === undefined) {
        return undefined;
    }
    return leftText.length + rightText.length <= maximumStringLength ? evaluated(leftText + rightText) : undefined;
}

function numericOperand(operand: PrimitiveValue): bigint | number {
    return typeof operand === 'bigint' ? operand : Number(operand);
}

function numericBinary(
    operator: SyntaxKind,
    left: bigint | number,
    right: bigint | number
): EvaluatedValue | undefined {
    if (typeof left === 'bigint' && typeof right === 'bigint') {
        return bigintArithmetic(operator, left, right);
    }
    return typeof left === 'number' && typeof right === 'number' ? numberBinary(operator, left, right) : undefined;
}

export function evaluatePrimitiveBinary(
    operator: SyntaxKind,
    left: PrimitiveValue,
    right: PrimitiveValue
): EvaluatedValue | undefined {
    const equality = primitiveEquality(operator, left, right);
    if (equality !== undefined) {
        return equality;
    }
    if (operator === SyntaxKind.PlusToken && [ left, right ].some(isString)) {
        return concatenatePrimitives(left, right);
    }
    const comparison = relationalComparison(operator, left, right);
    return comparison === undefined
        ? numericBinary(operator, numericOperand(left), numericOperand(right))
        : evaluated(comparison);
}

export function evaluatePrimitiveUnary(operator: SyntaxKind, operand: PrimitiveValue): EvaluatedValue | undefined {
    const value = numericOperand(operand);
    if (operator === SyntaxKind.MinusToken) {
        return evaluated(-value);
    }
    if (typeof value === 'number' && operator === SyntaxKind.TildeToken) {
        // eslint-disable-next-line no-bitwise -- Preserve JavaScript's integer coercion for a known numeric operand.
        return evaluated(~value);
    }
    return typeof value === 'number' && operator === SyntaxKind.PlusToken ? evaluated(value) : undefined;
}
