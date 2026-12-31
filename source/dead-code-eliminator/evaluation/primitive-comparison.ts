import { SyntaxKind } from 'ts-morph';
import { evaluated, type EvaluatedValue, type PrimitiveValue } from './primitive-value.ts';

function relationalOperand(value: PrimitiveValue): bigint | number | string {
    return typeof value === 'bigint' || typeof value === 'string' ? value : Number(value);
}

export function relationalComparison(
    operator: SyntaxKind,
    first: PrimitiveValue,
    second: PrimitiveValue
): boolean | undefined {
    const left = relationalOperand(first);
    const right = relationalOperand(second);
    const operations = new Map<SyntaxKind, () => boolean>([
        [ SyntaxKind.LessThanToken, function () {
            return left < right;
        } ],
        [ SyntaxKind.LessThanEqualsToken, function () {
            return left <= right;
        } ],
        [ SyntaxKind.GreaterThanToken, function () {
            return left > right;
        } ],
        [ SyntaxKind.GreaterThanEqualsToken, function () {
            return left >= right;
        } ]
    ]);
    return operations.get(operator)?.();
}

export function primitiveEquality(
    operator: SyntaxKind,
    left: PrimitiveValue,
    right: PrimitiveValue
): EvaluatedValue | undefined {
    if (operator !== SyntaxKind.EqualsEqualsToken && operator !== SyntaxKind.ExclamationEqualsToken) {
        return undefined;
    }
    // eslint-disable-next-line eqeqeq -- Evaluate JavaScript's coercive equality only after validating primitive operands.
    const equal = left == right;
    return evaluated(operator === SyntaxKind.EqualsEqualsToken ? equal : !equal);
}
