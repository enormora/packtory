import { isTruthy } from 'remeda';
import { SyntaxKind } from 'ts-morph';
import type { ImportedExpressionOrigin } from '../imported-expression-origin.ts';
import type { EvaluatedValue } from './primitive-value.ts';

export type AllocatedRecord = {
    readonly opaque?: never;
    readonly propertyReference: (key: string) => EvaluationReference | undefined;
};

type RecordResult = { readonly value: AllocatedRecord; };

type SymbolResult = { readonly value: symbol; };

type OpaqueKind = 'array' | 'callable' | 'object' | 'oversized-bigint' | 'primitive' | 'value';

type UnattributedOpaqueValue = {
    readonly opaque: OpaqueKind;
    readonly origin: undefined;
};

type ImportedOpaqueValue = {
    readonly opaque: 'callable' | 'object';
    readonly origin: ImportedExpressionOrigin;
};

type OpaqueValue = { readonly propertyReference?: never; } & (ImportedOpaqueValue | UnattributedOpaqueValue);
export type OpaqueResult = { readonly value: OpaqueValue; };

export type AbstractValue = EvaluatedValue | OpaqueResult | RecordResult | SymbolResult;

export type WritableEvaluationReference = {
    readonly value: AbstractValue;
    readonly assign: (value: AbstractValue) => AbstractValue;
};

export type ReadonlyEvaluationReference = {
    readonly value: AbstractValue;
    readonly assign?: never;
};

export type EvaluationReference = ReadonlyEvaluationReference | WritableEvaluationReference;

export function isPrimitiveResult(result: AbstractValue): result is EvaluatedValue {
    return result.value === null || typeof result.value !== 'object' && typeof result.value !== 'symbol';
}

export function isOpaqueResult(result: AbstractValue): result is OpaqueResult {
    return result.value !== null && typeof result.value === 'object' && result.value.opaque !== undefined;
}

export function opaqueResult(kind: OpaqueKind): OpaqueResult {
    return { value: { opaque: kind, origin: undefined } };
}

export function importedResult(kind: ImportedOpaqueValue['opaque'], origin: ImportedExpressionOrigin): OpaqueResult {
    return { value: { opaque: kind, origin } };
}

export function originOf(result: AbstractValue): ImportedExpressionOrigin | undefined {
    return isOpaqueResult(result) ? result.value.origin : undefined;
}

export function isSpreadSafeObjectResult(result: AbstractValue): boolean {
    return isOpaqueResult(result) && result.value.opaque === 'object';
}

export function isOpaqueArrayResult(result: AbstractValue): boolean {
    return isOpaqueResult(result) && result.value.opaque === 'array';
}

function hasUnknownPrimitiveShape(result: AbstractValue): boolean {
    return isOpaqueResult(result) && (result.value.opaque === 'primitive' || result.value.opaque === 'value');
}

export function isCoercionSafe(result: AbstractValue): boolean {
    if (isOpaqueResult(result)) {
        return result.value.opaque === 'primitive';
    }
    return isPrimitiveResult(result) && typeof result.value !== 'bigint';
}

export function truthinessOf(result: AbstractValue): boolean | undefined {
    if (hasUnknownPrimitiveShape(result)) {
        return undefined;
    }
    return isTruthy(result.value);
}

function nullishOf(result: AbstractValue): boolean | undefined {
    if (hasUnknownPrimitiveShape(result)) {
        return undefined;
    }
    return result.value === null || result.value === undefined;
}

export function knownConditionOf(result: AbstractValue): 'falsyNonNullish' | 'nullish' | 'truthy' | undefined {
    if (hasUnknownPrimitiveShape(result)) {
        return undefined;
    }
    const { value } = result;
    if (isTruthy(value)) {
        return 'truthy';
    }
    return value === null || value === undefined ? 'nullish' : 'falsyNonNullish';
}

export type ShortCircuitSelection = 'either' | 'left' | 'right';

function leftIsSelected(operator: SyntaxKind, left: AbstractValue): boolean | undefined {
    if (operator === SyntaxKind.AmpersandAmpersandToken) {
        const truthy = truthinessOf(left);
        return truthy === undefined ? undefined : !truthy;
    }
    if (operator === SyntaxKind.BarBarToken) {
        return truthinessOf(left);
    }
    const nullish = nullishOf(left);
    return nullish === undefined ? undefined : !nullish;
}

export function shortCircuitSelection(operator: SyntaxKind, left: AbstractValue): ShortCircuitSelection | undefined {
    const shortCircuiting = [
        SyntaxKind.AmpersandAmpersandToken,
        SyntaxKind.BarBarToken,
        SyntaxKind.QuestionQuestionToken
    ]
        .includes(operator);
    if (!shortCircuiting) {
        return undefined;
    }
    const selected = leftIsSelected(operator, left);
    if (selected === undefined) {
        return 'either';
    }
    return selected ? 'left' : 'right';
}

export function eitherResult(left: AbstractValue, right: AbstractValue): AbstractValue {
    return opaqueResult(isCoercionSafe(left) && isCoercionSafe(right) ? 'primitive' : 'value');
}

export function isRecordResult(result: AbstractValue): result is RecordResult {
    return result.value !== null && typeof result.value === 'object' &&
        result.value.propertyReference !== undefined;
}

type JavaScriptType = 'bigint' | 'boolean' | 'function' | 'number' | 'object' | 'string' | 'symbol' | 'undefined';

const opaqueTypeNames: Readonly<Record<OpaqueKind, JavaScriptType | undefined>> = {
    array: 'object',
    callable: 'function',
    object: 'object',
    'oversized-bigint': 'bigint',
    primitive: undefined,
    value: undefined
};

export function typeOfResult(result: AbstractValue): JavaScriptType | undefined {
    return isOpaqueResult(result) ? opaqueTypeNames[result.value.opaque] : typeof result.value;
}

export function strictlyEqualResults(left: AbstractValue, right: AbstractValue): boolean | undefined {
    if (isOpaqueResult(left) || isOpaqueResult(right)) {
        return undefined;
    }
    return left.value === right.value;
}

export function primitiveResult(result: AbstractValue | undefined): EvaluatedValue | undefined {
    return result !== undefined && isPrimitiveResult(result) ? result : undefined;
}
