import { isTruthy } from 'remeda';
import {
    SyntaxKind,
    type ArrowFunction,
    type ClassDeclaration,
    type ClassExpression,
    type FunctionDeclaration,
    type FunctionExpression,
    type GetAccessorDeclaration,
    type MethodDeclaration,
    type SetAccessorDeclaration,
    type Node as TypeScriptMorphNode
} from 'ts-morph';
import type { ImportedExpressionOrigin } from '../imported-expression-origin.ts';
import {
    evaluated,
    evaluatePrimitiveBinary,
    evaluatePrimitiveUnary,
    bigintOverflowIsNonzeroAndEffectFree,
    type EvaluatedValue,
    type PrimitiveValue
} from './primitive-value.ts';

export type DataSlot = {
    readonly kind: 'data';
    readonly value: AbstractValue;
    readonly getter: undefined;
    readonly setter: undefined;
    readonly writable: boolean;
    readonly enumerable: boolean;
    readonly configurable: boolean;
};

export type AccessorSlot = {
    readonly kind: 'accessor';
    readonly value: undefined;
    readonly getter: AbstractValue | undefined;
    readonly setter: AbstractValue | undefined;
    readonly writable: false;
    readonly enumerable: boolean;
    readonly configurable: boolean;
};

export type PropertySlot = AccessorSlot | DataSlot;

export type Allocation = Readonly<Record<string, never>>;

export type CollectionKind = 'Map' | 'Set' | 'WeakMap' | 'WeakSet';

type IntrinsicPrototype = CollectionKind | 'array' | 'function' | 'global' | 'object';

export type ObjectPrototype = AllocatedRecord | IntrinsicPrototype | 'unknown' | null;

export type SlotEntries = readonly (readonly [string, PropertySlot])[];

export type EntryKey = AllocatedRecord | PrimitiveValue;

export type CollectionEntries = readonly (readonly [EntryKey, AbstractValue | undefined])[];

export type AllocatedRecord = {
    readonly opaque?: never;
    readonly allocation: Allocation;
    readonly prototype: ObjectPrototype;
    readonly mutable: boolean;
    readonly ownSlot: (key: string) => PropertySlot | undefined;
    readonly ownEntries: () => SlotEntries | undefined;
    readonly defineSlot: (key: string, slot: PropertySlot) => boolean;
    readonly collection: CollectionKind | undefined;
    readonly entry: (key: EntryKey) => AbstractValue | undefined;
    readonly defineEntry: (key: EntryKey, value: AbstractValue | undefined) => boolean;
    readonly collectionEntries: () => CollectionEntries;
    readonly copy: () => AllocatedRecord;
};

type RecordResult = { readonly value: AllocatedRecord; };

type SymbolResult = { readonly value: symbol; };

type AccessorFunction = GetAccessorDeclaration | SetAccessorDeclaration;

type CallableFunction = ArrowFunction | FunctionDeclaration | FunctionExpression | MethodDeclaration;

export type ClosureFunction = AccessorFunction | CallableFunction;

export type ClassNode = ClassDeclaration | ClassExpression;

export type ReadonlyBindingCell = ReadonlyEvaluationReference & {
    readonly allocation: Allocation;
    readonly writable: false;
};

export type WritableBindingCell = WritableEvaluationReference & {
    readonly allocation: Allocation;
    readonly writable: true;
};

export type BindingCell = ReadonlyBindingCell | WritableBindingCell;

export type LocalScope = Pick<Map<TypeScriptMorphNode, BindingCell>, 'get' | 'set'> & {
    readonly fork: () => LocalScope;
    readonly bindings: () => readonly (readonly [TypeScriptMorphNode, BindingCell])[];
};

export type FunctionBinding = { readonly thisValue: AbstractValue; readonly values: readonly AbstractValue[]; };

export type Closure = {
    readonly opaque?: never;
    readonly ownSlot?: never;
    readonly closure: ClosureFunction;
    readonly scope: LocalScope;
    readonly lexicalThis: AbstractValue | undefined;
    readonly object: AllocatedRecord;
    readonly bound: FunctionBinding | undefined;
};

export type ClosureResult = { readonly value: Closure; };

export type InstanceField = { readonly key: string; readonly initializer: TypeScriptMorphNode | undefined; };

export type ClassValue = {
    readonly opaque?: never;
    readonly ownSlot?: never;
    readonly classNode: ClassNode;
    readonly scope: LocalScope;
    readonly parent: AbstractValue | undefined;
    readonly object: AllocatedRecord;
    readonly instanceFields: readonly InstanceField[];
};

export type ClassResult = { readonly value: ClassValue; };

type Alternatives = readonly [AbstractValue, ...AbstractValue[]];

type AlternativesResult = {
    readonly value: {
        readonly opaque?: never;
        readonly ownSlot?: never;
        readonly alternatives: Alternatives;
    };
};

const maximumAlternatives = 4;

type OpaqueKind = 'array' | 'callable' | 'object' | 'oversized-bigint' | 'primitive' | 'value';

type UnattributedOpaqueValue = {
    readonly opaque: OpaqueKind;
    readonly origin: undefined;
};

type ImportedOpaqueValue = {
    readonly opaque: 'callable' | 'object';
    readonly origin: ImportedExpressionOrigin;
};

type OpaqueValue = { readonly ownSlot?: never; } & (ImportedOpaqueValue | UnattributedOpaqueValue);
type OpaqueResult = { readonly value: OpaqueValue; };

export type IntrinsicKind = 'function' | 'object' | 'symbol';

type IntrinsicResult = {
    readonly value: {
        readonly opaque?: never;
        readonly ownSlot?: never;
        readonly intrinsic: string;
        readonly kind: IntrinsicKind;
    };
};

type IdentityResult = ClassResult | ClosureResult | IntrinsicResult | RecordResult | SymbolResult;

export type AbstractValue = AlternativesResult | EvaluatedValue | IdentityResult | OpaqueResult;

type WritableEvaluationReference = {
    readonly value: AbstractValue;
    readonly assign: (value: AbstractValue) => AbstractValue;
};

type ReadonlyEvaluationReference = {
    readonly value: AbstractValue;
    readonly assign?: never;
};

type GuardedEvaluationReference = {
    readonly value: AbstractValue;
    readonly assign: (value: AbstractValue) => AbstractValue | undefined;
};

export type BindingReference = ReadonlyEvaluationReference | WritableEvaluationReference;

export type EvaluationReference = BindingReference | GuardedEvaluationReference;

export function isPrimitiveResult(result: AbstractValue): result is EvaluatedValue {
    return result.value === null || typeof result.value !== 'object' && typeof result.value !== 'symbol';
}

function isOpaqueResult(result: AbstractValue): result is OpaqueResult {
    return result.value !== null && typeof result.value === 'object' && result.value.opaque !== undefined;
}

export function isClosureResult(result: AbstractValue): result is ClosureResult {
    return result.value !== null && typeof result.value === 'object' && Object.hasOwn(result.value, 'closure');
}

export function isClassResult(result: AbstractValue): result is ClassResult {
    return result.value !== null && typeof result.value === 'object' && Object.hasOwn(result.value, 'classNode');
}

export function isIntrinsicResult(result: AbstractValue): result is IntrinsicResult {
    return result.value !== null && typeof result.value === 'object' && Object.hasOwn(result.value, 'intrinsic');
}

function isAlternativesResult(result: AbstractValue): result is AlternativesResult {
    return result.value !== null && typeof result.value === 'object' && Object.hasOwn(result.value, 'alternatives');
}

export function alternativesOf(result: AbstractValue): Alternatives {
    return isAlternativesResult(result) ? result.value.alternatives : [ result ];
}

export function mapAlternatives(
    result: AbstractValue,
    map: (alternative: AbstractValue) => AbstractValue
): AbstractValue {
    if (!isAlternativesResult(result)) {
        return map(result);
    }
    const [ first, ...rest ] = result.value.alternatives;
    return { value: { alternatives: [ map(first), ...rest.map(map) ] } };
}

function isSameAlternative(left: AbstractValue, right: AbstractValue): boolean {
    return Object.is(left.value, right.value);
}

function agreedOutcome<Outcome>(
    alternatives: readonly AbstractValue[],
    outcome: (alternative: AbstractValue) => Outcome | undefined
): Outcome | undefined {
    const outcomes = new Set(alternatives.map(outcome));
    const [ agreed ] = outcomes;
    return outcomes.size === 1 ? agreed : undefined;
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

function isCoercionSafe(result: AbstractValue): boolean {
    if (isOpaqueResult(result)) {
        return result.value.opaque === 'primitive';
    }
    return isPrimitiveResult(result) && typeof result.value !== 'bigint';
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

function distinctAlternatives(left: AbstractValue, right: AbstractValue): Alternatives {
    let distinct = alternativesOf(left);
    for (const alternative of alternativesOf(right)) {
        const known = distinct.some(function (candidate) {
            return isSameAlternative(candidate, alternative);
        });
        if (!known) {
            distinct = [ ...distinct, alternative ];
        }
    }
    return distinct;
}

export function eitherResult(left: AbstractValue, right: AbstractValue): AbstractValue {
    const distinct = distinctAlternatives(left, right);
    if (distinct.length === 1) {
        return left;
    }
    return distinct.length > maximumAlternatives
        ? opaqueResult(distinct.every(isCoercionSafe) ? 'primitive' : 'value')
        : { value: { alternatives: distinct } };
}

function joinedWith(
    joined: AbstractValue | undefined,
    evaluateNext: () => AbstractValue | undefined
): AbstractValue | undefined {
    if (joined === undefined) {
        return undefined;
    }
    const next = evaluateNext();
    return next === undefined ? undefined : eitherResult(joined, next);
}

export function distributedResult(
    operand: AbstractValue,
    evaluate: (alternative: AbstractValue) => AbstractValue | undefined
): AbstractValue | undefined {
    const [ first, ...rest ] = alternativesOf(operand);
    let joined = evaluate(first);
    for (const alternative of rest) {
        joined = joinedWith(joined, function () {
            return evaluate(alternative);
        });
    }
    return joined;
}

export function distributedArguments(
    values: readonly AbstractValue[],
    evaluate: (values: readonly AbstractValue[]) => AbstractValue | undefined
): AbstractValue | undefined {
    const alternatives = values.find(isAlternativesResult);
    if (alternatives === undefined) {
        return evaluate(values);
    }
    const position = values.indexOf(alternatives);
    return distributedResult(alternatives, function (alternative) {
        return distributedArguments(values.with(position, alternative), evaluate);
    });
}

function distributedPairResult(
    left: AbstractValue,
    right: AbstractValue,
    evaluate: (leftAlternative: AbstractValue, rightAlternative: AbstractValue) => AbstractValue | undefined
): AbstractValue | undefined {
    return distributedResult(left, function (leftAlternative) {
        return distributedResult(right, function (rightAlternative) {
            return evaluate(leftAlternative, rightAlternative);
        });
    });
}

export function isRecordResult(result: AbstractValue): result is RecordResult {
    return result.value !== null && typeof result.value === 'object' &&
        result.value.ownSlot !== undefined;
}

export function objectOfResult(result: AbstractValue): AllocatedRecord | undefined {
    if (isRecordResult(result)) {
        return result.value;
    }
    return isClosureResult(result) || isClassResult(result) ? result.value.object : undefined;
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

function singleStrictEquality(left: AbstractValue, right: AbstractValue): boolean | undefined {
    if (isOpaqueResult(left) || isOpaqueResult(right)) {
        return undefined;
    }
    if (isIntrinsicResult(left) && isIntrinsicResult(right)) {
        return left.value.intrinsic === right.value.intrinsic ? true : undefined;
    }
    return left.value === right.value;
}

export function strictlyEqualResults(left: AbstractValue, right: AbstractValue): boolean | undefined {
    return agreedOutcome(alternativesOf(left), function (leftAlternative) {
        return agreedOutcome(alternativesOf(right), function (rightAlternative) {
            return singleStrictEquality(leftAlternative, rightAlternative);
        });
    });
}

function oversizedBigIntResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): OpaqueResult | undefined {
    return bigintOverflowIsNonzeroAndEffectFree(operator, left.value, right.value)
        ? opaqueResult('oversized-bigint')
        : undefined;
}

export function primitiveResult(result: AbstractValue | undefined): EvaluatedValue | undefined {
    return result !== undefined && isPrimitiveResult(result) ? result : undefined;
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

function singleBinaryResult(
    operator: SyntaxKind,
    left: AbstractValue,
    right: AbstractValue
): AbstractValue | undefined {
    if (operator === SyntaxKind.EqualsEqualsEqualsToken || operator === SyntaxKind.ExclamationEqualsEqualsToken) {
        return strictEqualityResult(operator, left, right);
    }
    return looseNullishEqualityResult(operator, left, right) ??
        evaluatePrimitiveBinary(operator, left.value, right.value) ??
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
