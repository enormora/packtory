import { SyntaxKind } from 'ts-morph';
import { evaluated, type EvaluatedValue } from './primitive-value.ts';

function numericArithmetic(operator: SyntaxKind, left: number, right: number): number | undefined {
    const operations = new Map<SyntaxKind, () => number>([
        [ SyntaxKind.PlusToken, function () {
            return left + right;
        } ],
        [ SyntaxKind.MinusToken, function () {
            return left - right;
        } ],
        [ SyntaxKind.AsteriskToken, function () {
            return left * right;
        } ],
        [ SyntaxKind.SlashToken, function () {
            return left / right;
        } ],
        [ SyntaxKind.PercentToken, function () {
            return left % right;
        } ],
        [ SyntaxKind.AsteriskAsteriskToken, function () {
            return left ** right;
        } ]
    ]);
    return operations.get(operator)?.();
}

/* eslint-disable no-bitwise -- Numeric evaluation requires JavaScript's exact integer coercion and shift semantics. */
function numericBitwise(operator: SyntaxKind, left: number, right: number): number | undefined {
    const operations = new Map<SyntaxKind, () => number>([
        [ SyntaxKind.AmpersandToken, function () {
            return left & right;
        } ],
        [ SyntaxKind.BarToken, function () {
            return left | right;
        } ],
        [ SyntaxKind.CaretToken, function () {
            return left ^ right;
        } ],
        [ SyntaxKind.LessThanLessThanToken, function () {
            return left << right;
        } ],
        [ SyntaxKind.GreaterThanGreaterThanToken, function () {
            return left >> right;
        } ],
        [ SyntaxKind.GreaterThanGreaterThanGreaterThanToken, function () {
            return left >>> right;
        } ]
    ]);
    return operations.get(operator)?.();
}
/* eslint-enable no-bitwise -- Integer operator implementations end here. */

export function numberBinary(operator: SyntaxKind, left: number, right: number): EvaluatedValue | undefined {
    const value = numericArithmetic(operator, left, right) ?? numericBitwise(operator, left, right);
    return value === undefined ? undefined : evaluated(value);
}
