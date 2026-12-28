import type { CollectionKind } from './abstract-value.ts';

export function functionPrototypeMembers(): ReadonlySet<string> {
    return new Set([ 'apply', 'arguments', 'bind', 'call', 'caller' ]);
}

export function collectionPrototypeMembers(collection: CollectionKind): ReadonlySet<string> {
    const weak = [ 'delete', 'has' ];
    const members: Readonly<Record<CollectionKind, readonly string[]>> = {
        WeakSet: [ ...weak, 'add' ],
        WeakMap: [ ...weak, 'get', 'set' ],
        Set: [ ...weak, 'add', 'clear', 'entries', 'forEach', 'keys', 'size', 'values', '@@iterator' ],
        Map: [ ...weak, 'clear', 'entries', 'forEach', 'get', 'keys', 'set', 'size', 'values', '@@iterator' ]
    };
    return new Set(members[collection]);
}

export function objectPrototypeMembers(): ReadonlySet<string> {
    return new Set([
        '__defineGetter__',
        '__defineSetter__',
        '__lookupGetter__',
        '__lookupSetter__',
        '__proto__',
        'constructor',
        'hasOwnProperty',
        'isPrototypeOf',
        'propertyIsEnumerable',
        'toLocaleString',
        'toString',
        'valueOf'
    ]);
}
