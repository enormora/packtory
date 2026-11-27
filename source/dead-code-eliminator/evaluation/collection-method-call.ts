import {
    isPrimitiveResult,
    objectOfResult,
    type AbstractValue,
    type CollectionKind
} from './abstract-value.ts';
import { collectionKinds, collectionMethodNames, type CollectionMethodName } from './collection-kind.ts';
import type { EvaluationContext, Invocation } from './evaluation-context.ts';
import { slotStore, type SlotStore } from './object-model.ts';
import { evaluated } from './primitive-value.ts';

export type IntrinsicFunction = (invocation: Invocation, context: EvaluationContext) => AbstractValue | undefined;

type CollectionAccess = { readonly store: SlotStore; readonly key: unknown; };

type CollectionMethod = (access: CollectionAccess, invocation: Invocation) => AbstractValue | undefined;

type CollectionKey = { readonly key: unknown; readonly holdsObject: boolean; };

function argumentAt(invocation: Invocation, index: number): AbstractValue {
    return invocation.values[index] ?? evaluated(undefined);
}

function collectionKeyOf(value: AbstractValue): CollectionKey | undefined {
    if (isPrimitiveResult(value)) {
        return { key: value.value, holdsObject: false };
    }
    const object = objectOfResult(value);
    return object === undefined ? undefined : { key: object, holdsObject: true };
}

function isWeak(kind: CollectionKind): boolean {
    return kind === 'WeakMap' || kind === 'WeakSet';
}

function acceptedKey(kind: CollectionKind, invocation: Invocation): CollectionKey | undefined {
    const key = collectionKeyOf(argumentAt(invocation, 0));
    return key?.holdsObject === true || !isWeak(kind) ? key : undefined;
}

function receiverStore(
    kind: CollectionKind,
    invocation: Invocation,
    context: EvaluationContext
): SlotStore | undefined {
    const receiver = objectOfResult(invocation.thisValue ?? evaluated(undefined));
    return receiver?.collection === kind ? slotStore(receiver, context) : undefined;
}

function collectionAccess(
    kind: CollectionKind,
    invocation: Invocation,
    context: EvaluationContext
): CollectionAccess | undefined {
    const store = receiverStore(kind, invocation, context);
    const key = acceptedKey(kind, invocation);
    return store === undefined || key === undefined ? undefined : { store, key: key.key };
}

function storedEntry(entryValueIndex: number): CollectionMethod {
    return function (access, invocation) {
        const stored = access.store.defineEntry(access.key, argumentAt(invocation, entryValueIndex));
        return stored ? invocation.thisValue : undefined;
    };
}

function entryPresence(access: CollectionAccess): AbstractValue {
    return evaluated(access.store.entry(access.key) !== undefined);
}

function entryValue(access: CollectionAccess): AbstractValue {
    return access.store.entry(access.key) ?? evaluated(undefined);
}

function deletedEntry(access: CollectionAccess): AbstractValue | undefined {
    if (access.store.entry(access.key) === undefined) {
        return evaluated(false);
    }
    return access.store.defineEntry(access.key, undefined) ? evaluated(true) : undefined;
}

function methodOf(name: CollectionMethodName): CollectionMethod {
    const methods: Readonly<Record<CollectionMethodName, CollectionMethod>> = {
        add: storedEntry(0),
        delete: deletedEntry,
        get: entryValue,
        has: entryPresence,
        set: storedEntry(1)
    };
    return methods[name];
}

export function collectionFunctions(): readonly (readonly [string, IntrinsicFunction])[] {
    return collectionKinds().flatMap(function (kind) {
        return collectionMethodNames(kind).map(function (name) {
            const intrinsicFunction: IntrinsicFunction = function (invocation, context) {
                const access = collectionAccess(kind, invocation, context);
                return access === undefined ? undefined : methodOf(name)(access, invocation);
            };
            return [ `${kind}.prototype.${name}`, intrinsicFunction ] as const;
        });
    });
}
