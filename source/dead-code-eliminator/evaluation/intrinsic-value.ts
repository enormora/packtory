import type { Identifier, Node as TypeScriptMorphNode } from 'ts-morph';
import { opaqueResult, type AbstractValue, type IntrinsicKind } from './abstract-value.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { resolvesToGlobal } from './global-reference.ts';
import { collectionKinds, collectionMethodNames } from './collection-kind.ts';
import { evaluated } from './primitive-value.ts';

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

function intrinsicKindOf(path: string): IntrinsicKind | undefined {
    const separator = path.lastIndexOf('.');
    return separator === -1
        ? rootKind(path)
        : memberKind(path.slice(0, separator), path.slice(separator + 1));
}

function isIntact(path: string, site: TypeScriptMorphNode): boolean {
    return intrinsicIntegrityOf(site.getSourceFile()).isIntact(path.split('.'));
}

function intrinsicResult(path: string, kind: IntrinsicKind): AbstractValue {
    return { value: { intrinsic: path, kind } };
}

export function intrinsicNamedValue(name: string, site: TypeScriptMorphNode): AbstractValue | undefined {
    const kind = intrinsicKindOf(name);
    return kind !== undefined && isIntact(name, site) ? intrinsicResult(name, kind) : undefined;
}

export function intrinsicGlobalValue(identifier: Identifier): AbstractValue | undefined {
    return resolvesToGlobal(identifier) ? intrinsicNamedValue(identifier.getText(), identifier) : undefined;
}

export function intrinsicPrototypeMember(owners: readonly string[], key: string): AbstractValue | undefined {
    const [ member ] = owners.flatMap(function (owner) {
        const path = `${owner}.prototype.${key}`;
        const kind = intrinsicKindOf(path);
        return kind === undefined ? [] : [ intrinsicResult(path, kind) ];
    });
    return member;
}

export function isIntrinsicGlobalName(name: string | undefined): boolean {
    return intrinsicKindOf(String(name)) !== undefined;
}

export function intrinsicHasMember(owner: string, key: string): boolean {
    return intrinsicKindOf(`${owner}.${key}`) !== undefined;
}

function numberConstant(path: string): AbstractValue | undefined {
    const constants = new Map<string, number>([
        [ 'Number.MAX_SAFE_INTEGER', Number.MAX_SAFE_INTEGER ],
        [ 'Number.MIN_SAFE_INTEGER', Number.MIN_SAFE_INTEGER ],
        [ 'Number.MAX_VALUE', Number.MAX_VALUE ],
        [ 'Number.MIN_VALUE', Number.MIN_VALUE ],
        [ 'Number.EPSILON', Number.EPSILON ],
        [ 'Number.POSITIVE_INFINITY', Number.POSITIVE_INFINITY ],
        [ 'Number.NEGATIVE_INFINITY', Number.NEGATIVE_INFINITY ]
    ]);
    const value = constants.get(path);
    return value === undefined ? undefined : evaluated(value);
}

function knownMember(path: string): AbstractValue | undefined {
    const kind = intrinsicKindOf(path);
    return kind === undefined ? numberConstant(path) : intrinsicResult(path, kind);
}

export function intrinsicMemberValue(
    owner: string,
    ownerKind: IntrinsicKind,
    key: string,
    site: TypeScriptMorphNode
): AbstractValue | undefined {
    const path = `${owner}.${key}`;
    if (!isIntact(path, site)) {
        return undefined;
    }
    const known = knownMember(path);
    if (known !== undefined) {
        return known;
    }
    if (ownerKind !== 'function') {
        return undefined;
    }
    return intrinsicPrototypeMember([ 'Function' ], key) ?? opaqueResult('value');
}
