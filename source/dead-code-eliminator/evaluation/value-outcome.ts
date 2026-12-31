import { isTruthy } from 'remeda';
import { SyntaxKind } from 'ts-morph';
import { alternativesOf, agreedOutcome } from './value-alternatives.ts';
import {
    isOpaqueResult,
    isClosureResult,
    isClassResult,
    isIntrinsicResult,
    type OpaqueKind,
    type AbstractValue
} from './abstract-value.ts';

export type ShortCircuitSelection = 'either' | 'left' | 'right';

type JavaScriptType = 'bigint' | 'boolean' | 'function' | 'number' | 'object' | 'string' | 'symbol' | 'undefined';

function hasUnknownPrimitiveShape(result: AbstractValue): boolean {
    return isOpaqueResult(result) && (result.value.opaque === 'primitive' || result.value.opaque === 'value');
}

function singleTruthiness(result: AbstractValue): boolean | undefined {
    if (hasUnknownPrimitiveShape(result)) {
        return undefined;
    }
    return isTruthy(result.value);
}

function singleNullishOutcome(result: AbstractValue): boolean | undefined {
    if (hasUnknownPrimitiveShape(result)) {
        return undefined;
    }
    return result.value === null || result.value === undefined;
}

function singleKnownCondition(result: AbstractValue): 'falsyNonNullish' | 'nullish' | 'truthy' | undefined {
    if (hasUnknownPrimitiveShape(result)) {
        return undefined;
    }
    const { value } = result;
    if (isTruthy(value)) {
        return 'truthy';
    }
    return value === null || value === undefined ? 'nullish' : 'falsyNonNullish';
}

export function knownConditionOf(result: AbstractValue): 'falsyNonNullish' | 'nullish' | 'truthy' | undefined {
    return agreedOutcome(alternativesOf(result), singleKnownCondition);
}

export function truthinessOf(result: AbstractValue): boolean | undefined {
    return agreedOutcome(alternativesOf(result), singleTruthiness);
}

export function nullishOf(result: AbstractValue): boolean | undefined {
    return agreedOutcome(alternativesOf(result), singleNullishOutcome);
}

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

const opaqueTypeNames: Readonly<Record<OpaqueKind, JavaScriptType | undefined>> = {
    array: 'object',
    callable: 'function',
    object: 'object',
    'oversized-bigint': 'bigint',
    primitive: undefined,
    value: undefined
};

function singleTypeOf(result: AbstractValue): JavaScriptType | undefined {
    if (isClosureResult(result) || isClassResult(result)) {
        return 'function';
    }
    if (isIntrinsicResult(result)) {
        return result.value.kind;
    }
    return isOpaqueResult(result) ? opaqueTypeNames[result.value.opaque] : typeof result.value;
}

export function typeOfResult(result: AbstractValue): JavaScriptType | undefined {
    return agreedOutcome(alternativesOf(result), singleTypeOf);
}
