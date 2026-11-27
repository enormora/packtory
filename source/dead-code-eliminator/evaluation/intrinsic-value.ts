import type { Identifier, Node as TypeScriptMorphNode } from 'ts-morph';
import { opaqueResult, type AbstractValue, type IntrinsicKind } from './abstract-value.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { resolvesToGlobal } from './global-reference.ts';

type IntrinsicTable = ReadonlyMap<string, IntrinsicKind>;

function namesOf(
    owner: string,
    names: readonly string[],
    kind: IntrinsicKind
): readonly (readonly [string, IntrinsicKind])[] {
    return names.map(function (name) {
        return [ `${owner}.${name}`, kind ] as const;
    });
}

function constructorEntries(): readonly (readonly [string, IntrinsicKind])[] {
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
    ]
        .flatMap(function (name) {
            return [
                [ name, 'function' ],
                [ `${name}.prototype`, name === 'Function' ? 'function' : 'object' ]
            ] as const;
        });
}

function intrinsicTable(): IntrinsicTable {
    return new Map([
        ...constructorEntries(),
        [ 'Math', 'object' ],
        [ 'JSON', 'object' ],
        [ 'Reflect', 'object' ],
        ...namesOf('Object', [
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
        ], 'function'),
        ...namesOf('Object.prototype', [
            'hasOwnProperty',
            'isPrototypeOf',
            'propertyIsEnumerable',
            'toString',
            'valueOf'
        ], 'function'),
        ...namesOf('Function.prototype', [ 'apply', 'bind', 'call' ], 'function'),
        ...namesOf('Array', [ 'from', 'isArray', 'of' ], 'function'),
        ...namesOf('Symbol', [ 'for', 'keyFor' ], 'function'),
        ...namesOf('Symbol', [ 'asyncIterator', 'hasInstance', 'iterator', 'toPrimitive', 'toStringTag' ], 'symbol')
    ]);
}

function isIntact(path: string, site: TypeScriptMorphNode): boolean {
    return intrinsicIntegrityOf(site.getSourceFile()).isIntact(path.split('.'));
}

function intrinsicResult(path: string, kind: IntrinsicKind): AbstractValue {
    return { value: { intrinsic: path, kind } };
}

export function intrinsicNamedValue(name: string, site: TypeScriptMorphNode): AbstractValue | undefined {
    const kind = intrinsicTable().get(name);
    return kind !== undefined && isIntact(name, site) ? intrinsicResult(name, kind) : undefined;
}

export function intrinsicGlobalValue(identifier: Identifier): AbstractValue | undefined {
    return resolvesToGlobal(identifier) ? intrinsicNamedValue(identifier.getText(), identifier) : undefined;
}

export function intrinsicPrototypeMember(owners: readonly string[], key: string): AbstractValue | undefined {
    const table = intrinsicTable();
    const [ member ] = owners.flatMap(function (owner) {
        const path = `${owner}.prototype.${key}`;
        const kind = table.get(path);
        return kind === undefined ? [] : [ intrinsicResult(path, kind) ];
    });
    return member;
}

export function intrinsicHasMember(owner: string, key: string): boolean {
    return intrinsicTable().has(`${owner}.${key}`);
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
    const kind = intrinsicTable().get(path);
    if (kind !== undefined) {
        return intrinsicResult(path, kind);
    }
    if (ownerKind !== 'function') {
        return undefined;
    }
    return intrinsicPrototypeMember([ 'Function' ], key) ?? opaqueResult('value');
}
