import type { IntrinsicKind } from './abstract-value.ts';
import { collectionKinds, collectionMethodNames } from './collection-kind.ts';

type MemberKinds = ReadonlyMap<string, IntrinsicKind>;

function functionsNamed(names: readonly string[]): MemberKinds {
    return new Map(names.map(function (name) {
        return [ name, 'function' ] as const;
    }));
}

function constructorNames(): readonly string[] {
    return [
        'Object',
        'Function',
        'Array',
        'Error',
        'TypeError',
        'RangeError',
        'SyntaxError',
        'ReferenceError',
        'Symbol',
        'Map',
        'Set',
        'WeakMap',
        'WeakSet',
        'Promise',
        'RegExp',
        'Number',
        'String',
        'Boolean'
    ];
}

function rootKind(name: string): IntrinsicKind | undefined {
    if (name === 'BigInt' || constructorNames().includes(name)) {
        return 'function';
    }
    return [ 'Math', 'JSON', 'Reflect' ].includes(name) ? 'object' : undefined;
}

function objectMembers(): MemberKinds {
    return functionsNamed([
        'assign',
        'create',
        'defineProperty',
        'entries',
        'freeze',
        'fromEntries',
        'getOwnPropertyDescriptor',
        'getOwnPropertyNames',
        'getPrototypeOf',
        'hasOwn',
        'keys',
        'setPrototypeOf',
        'values'
    ]);
}

function objectPrototypeMembers(): MemberKinds {
    return functionsNamed([ 'hasOwnProperty', 'isPrototypeOf', 'propertyIsEnumerable', 'toString', 'valueOf' ]);
}

function functionPrototypeMembers(): MemberKinds {
    return functionsNamed([ 'apply', 'bind', 'call' ]);
}

function arrayMembers(): MemberKinds {
    return functionsNamed([ 'from', 'isArray', 'of' ]);
}

function arrayPrototypeMembers(): MemberKinds {
    return functionsNamed([ 'map', 'push' ]);
}

function symbolMembers(): MemberKinds {
    return new Map([
        ...functionsNamed([ 'for', 'keyFor' ]),
        ...[ 'asyncIterator', 'hasInstance', 'iterator', 'toPrimitive', 'toStringTag' ].map(function (name) {
            return [ name, 'symbol' ] as const;
        })
    ]);
}

function collectionPrototypeMembers(owner: string): MemberKinds {
    const kind = collectionKinds().find(function (candidate) {
        return `${candidate}.prototype` === owner;
    });
    return kind === undefined ? new Map() : functionsNamed(collectionMethodNames(kind));
}

function memberKinds(owner: string): MemberKinds {
    const owners = new Map<string, () => MemberKinds>([
        [ 'Object', objectMembers ],
        [ 'Object.prototype', objectPrototypeMembers ],
        [ 'Function.prototype', functionPrototypeMembers ],
        [ 'Array', arrayMembers ],
        [ 'Array.prototype', arrayPrototypeMembers ],
        [ 'Symbol', symbolMembers ]
    ]);
    return owners.get(owner)?.() ?? collectionPrototypeMembers(owner);
}

function memberKind(owner: string, key: string): IntrinsicKind | undefined {
    if (key === 'prototype' && constructorNames().includes(owner)) {
        return owner === 'Function' ? 'function' : 'object';
    }
    return memberKinds(owner).get(key);
}

export function intrinsicKindOf(path: string): IntrinsicKind | undefined {
    const separator = path.lastIndexOf('.');
    return separator === -1
        ? rootKind(path)
        : memberKind(path.slice(0, separator), path.slice(separator + 1));
}

export function isIntrinsicGlobalName(name: string | undefined): boolean {
    return intrinsicKindOf(String(name)) !== undefined;
}

export function intrinsicHasMember(owner: string, key: string): boolean {
    return intrinsicKindOf(`${owner}.${key}`) !== undefined;
}
