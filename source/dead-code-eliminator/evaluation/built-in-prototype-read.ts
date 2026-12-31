import { constant } from 'remeda';
import { match } from 'ts-pattern';
import type { AbstractValue, TerminalPrototype } from './abstract-value.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { evaluated } from './primitive-value.ts';
import { globalMemberValue } from './global-object.ts';
import { intrinsicPrototypeMember } from './intrinsic-value.ts';
import {
    collectionPrototypeMembers,
    functionPrototypeMembers,
    objectPrototypeMembers
} from './intrinsic-prototype-members.ts';
import { isArrayIndexKey } from './array-index-key.ts';
import type { PropertyAccess } from './evaluation-context.ts';

function intrinsicRead(
    owners: readonly string[],
    inheritsMember: boolean,
    access: PropertyAccess
): AbstractValue | undefined {
    const integrity = intrinsicIntegrityOf(access.site.getSourceFile());
    const intact = owners.every(function (owner) {
        return integrity.isIntact([ owner, 'prototype', access.key ]);
    });
    if (!intact) {
        return undefined;
    }
    return inheritsMember ? intrinsicPrototypeMember(owners, access.key) : evaluated(undefined);
}

export function terminalRead(prototype: TerminalPrototype, access: PropertyAccess): AbstractValue | undefined {
    const inheritsObjectMember = objectPrototypeMembers().has(access.key);
    return match(prototype)
        .with(null, function () {
            return evaluated(undefined);
        })
        .with('object', function () {
            return intrinsicRead([ 'Object' ], inheritsObjectMember, access);
        })
        .with('array', function () {
            return intrinsicRead(
                [ 'Array', 'Object' ],
                inheritsObjectMember || !isArrayIndexKey(access.key),
                access
            );
        })
        .with('function', function () {
            return intrinsicRead(
                [ 'Function', 'Object' ],
                inheritsObjectMember || functionPrototypeMembers().has(access.key),
                access
            );
        })
        .with('global', function () {
            return globalMemberValue(access.key, access.site);
        })
        .with('Map', 'Set', 'WeakMap', 'WeakSet', function (collection) {
            return intrinsicRead(
                [ collection, 'Object' ],
                inheritsObjectMember || collectionPrototypeMembers(collection).has(access.key),
                access
            );
        })
        .with('unknown', constant(undefined))
        .exhaustive();
}
