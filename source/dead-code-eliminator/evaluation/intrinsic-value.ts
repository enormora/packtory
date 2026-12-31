import type { Identifier, Node as TypeScriptMorphNode } from 'ts-morph';
import { opaqueResult, type AbstractValue, type IntrinsicKind } from './abstract-value.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { resolvesToGlobal } from './global-reference.ts';
import { intrinsicKindOf } from './intrinsic-names.ts';
import { numberConstant } from './number-constant.ts';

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
