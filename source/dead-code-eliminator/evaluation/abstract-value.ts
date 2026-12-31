import type {
    ArrowFunction,
    ClassDeclaration,
    ClassExpression,
    FunctionDeclaration,
    FunctionExpression,
    GetAccessorDeclaration,
    MethodDeclaration,
    SetAccessorDeclaration,
    Node as TypeScriptMorphNode
} from 'ts-morph';
import type { EvaluatedValue, PrimitiveValue } from './primitive-value.ts';

export type TerminalPrototype = Exclude<ObjectPrototype, AllocatedRecord>;

export type ImportedCallResult = { readonly type: 'call-result'; };

export type ImportedExpressionOrigin = {
    readonly from: string;
    readonly path: readonly (ImportedCallResult | string)[];
};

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

export type Alternatives = readonly [AbstractValue, ...AbstractValue[]];

export type AlternativesResult = {
    readonly value: {
        readonly opaque?: never;
        readonly ownSlot?: never;
        readonly alternatives: Alternatives;
    };
};
export type OpaqueKind = 'array' | 'callable' | 'object' | 'oversized-bigint' | 'primitive' | 'value';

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

export function isOpaqueResult(result: AbstractValue): result is OpaqueResult {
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

export function isCoercionSafe(result: AbstractValue): boolean {
    if (isOpaqueResult(result)) {
        return result.value.opaque === 'primitive';
    }
    return isPrimitiveResult(result) && typeof result.value !== 'bigint';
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

export function primitiveResult(result: AbstractValue | undefined): EvaluatedValue | undefined {
    return result !== undefined && isPrimitiveResult(result) ? result : undefined;
}

export function isRecordKey(key: EntryKey): key is AllocatedRecord {
    return typeof key === 'object' && key !== null;
}

export function accessorSlot(getter: AbstractValue | undefined, setter: AbstractValue | undefined): AccessorSlot {
    return {
        kind: 'accessor',
        value: undefined,
        getter,
        setter,
        writable: false,
        enumerable: true,
        configurable: true
    };
}

export function dataSlot(value: AbstractValue): DataSlot {
    return {
        kind: 'data',
        value,
        getter: undefined,
        setter: undefined,
        writable: true,
        enumerable: true,
        configurable: true
    };
}
