import type { CollectionKind } from './abstract-value.ts';

export type CollectionMethodName = 'add' | 'delete' | 'get' | 'has' | 'set';

export function collectionKinds(): readonly CollectionKind[] {
    return [ 'Map', 'Set', 'WeakMap', 'WeakSet' ];
}

export function collectionMethodNames(kind: CollectionKind): readonly CollectionMethodName[] {
    return kind === 'Set' || kind === 'WeakSet' ? [ 'add', 'delete', 'has' ] : [ 'delete', 'get', 'has', 'set' ];
}
