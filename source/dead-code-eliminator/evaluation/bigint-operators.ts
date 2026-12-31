import { SyntaxKind } from 'ts-morph';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

const bigintBase = 2n;

const maximumBigIntBits = 4096n;

const engineSafeBigIntBits = 1_048_576n;

const bigintZero = 0n;

const maximumBigIntMagnitude = bigintBase ** maximumBigIntBits;

const binaryRadix = 2;

type ExponentiationOutcome = 'exact' | 'oversized' | undefined;

function bigintBitLength(value: bigint): bigint {
    return value === bigintZero ? bigintZero : BigInt(value.toString(binaryRadix).replace('-', '').length);
}

function exponentiationOutcome(base: bigint, exponent: bigint): ExponentiationOutcome {
    if (exponent < bigintZero) {
        return undefined;
    }
    const bits = bigintBitLength(base) * exponent;
    if (bits <= maximumBigIntBits) {
        return 'exact';
    }
    return bits <= engineSafeBigIntBits ? 'oversized' : undefined;
}

export function boundedBigInt(value: bigint): EvaluatedValue | undefined {
    return value > -maximumBigIntMagnitude && value < maximumBigIntMagnitude ? evaluated(value) : undefined;
}

function guardedBigIntOperations(left: bigint, right: bigint): readonly (readonly [SyntaxKind, () => bigint])[] {
    const exponentiation = exponentiationOutcome(left, right) === 'exact'
        ? [
            [ SyntaxKind.AsteriskAsteriskToken, function () {
                return left ** right;
            } ] as const
        ]
        : [];
    const division = right === bigintZero
        ? []
        : [
            [ SyntaxKind.SlashToken, function () {
                return left / right;
            } ] as const,
            [ SyntaxKind.PercentToken, function () {
                return left % right;
            } ] as const
        ];
    return [ ...exponentiation, ...division ];
}

export function bigintArithmetic(operator: SyntaxKind, left: bigint, right: bigint): EvaluatedValue | undefined {
    if (boundedBigInt(left) === undefined || boundedBigInt(right) === undefined) {
        return undefined;
    }
    const operations = new Map<SyntaxKind, () => bigint>([
        [ SyntaxKind.PlusToken, function () {
            return left + right;
        } ],
        [ SyntaxKind.MinusToken, function () {
            return left - right;
        } ],
        [ SyntaxKind.AsteriskToken, function () {
            return left * right;
        } ],
        ...guardedBigIntOperations(left, right)
    ]);
    const operation = operations.get(operator);
    return operation === undefined ? undefined : boundedBigInt(operation());
}

function isOverflowingBigIntOperator(operator: SyntaxKind): boolean {
    return [ SyntaxKind.PlusToken, SyntaxKind.MinusToken, SyntaxKind.AsteriskToken ].includes(operator);
}

export function bigintOverflowIsNonzeroAndEffectFree(operator: SyntaxKind, left: unknown, right: unknown): boolean {
    if (
        typeof left !== 'bigint' || typeof right !== 'bigint' ||
        boundedBigInt(left) === undefined || boundedBigInt(right) === undefined
    ) {
        return false;
    }
    return operator === SyntaxKind.AsteriskAsteriskToken
        ? exponentiationOutcome(left, right) === 'oversized'
        : isOverflowingBigIntOperator(operator);
}
