import type { Expression, NumericLiteral } from 'ts-morph';

export type PrimitiveValue = bigint | boolean | number | string | null | undefined;
export type EvaluatedValue = { readonly value: PrimitiveValue; };
export type PrimitiveEvaluator = (expression: Expression) => EvaluatedValue | undefined;

export function evaluated(value: PrimitiveValue): EvaluatedValue {
    return { value };
}

export function numericLiteralValue(literal: NumericLiteral): number {
    return Number(literal.compilerNode.text);
}
