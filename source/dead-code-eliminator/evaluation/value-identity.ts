import type {
    AbstractValue,
    AllocatedRecord,
    BindingCell,
    ClassValue,
    Closure,
    EntryKey,
    LocalScope,
    PropertySlot
} from './abstract-value.ts';

export type IdentitiesByKind = {
    readonly cell: BindingCell;
    readonly class: ClassValue;
    readonly closure: Closure;
    readonly record: AllocatedRecord;
    readonly scope: LocalScope;
};

export type IdentityKind = keyof IdentitiesByKind;

export type IdentityOfKind<Kind extends IdentityKind> = {
    readonly [Each in Kind]: { readonly kind: Each; readonly identity: IdentitiesByKind[Each]; };
}[Kind];

export type ValueIdentity = IdentityOfKind<IdentityKind>;

export type IdentityCorrespondence = readonly [original: ValueIdentity, clone: ValueIdentity];

export type ValueCloning = {
    readonly value: (value: AbstractValue) => AbstractValue;
    readonly slot: (slot: PropertySlot) => PropertySlot;
    readonly key: (key: EntryKey) => EntryKey;
    readonly record: (record: AllocatedRecord) => AllocatedRecord;
    readonly identity: (identity: ValueIdentity) => ValueIdentity;
};

export function isOfKind<Kind extends IdentityKind>(
    identity: ValueIdentity,
    kind: Kind
): identity is IdentityOfKind<Kind> & ValueIdentity {
    return identity.kind === kind;
}
