import { ts, type Identifier, type Node as TypeScriptMorphNode } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { resolvesToGlobal } from './global-reference.ts';
import { intrinsicGlobalValue, intrinsicNamedValue } from './intrinsic-value.ts';
import { evaluated } from './primitive-value.ts';
import { isPackageSource } from './package-export.ts';

export type GlobalObjectRoot = Readonly<Record<string, never>>;

export const globalObjectRoot: GlobalObjectRoot = {};

export type GlobalObjectWriters = {
    readonly bundleWritesGlobals: boolean;
    readonly packageRoots: readonly string[];
};

export type StateRoot = GlobalObjectRoot | string;

function isDeclaredGlobal(name: string, site: TypeScriptMorphNode): boolean {
    const checker = site.getProject().getTypeChecker().compilerObject;
    return checker.resolveName(name, undefined, ts.SymbolFlags.Value, false) !== undefined;
}

export function isHostObjectName(name: string | undefined): name is 'process' {
    return name === 'process';
}

export function globalMemberValue(key: string, site: TypeScriptMorphNode): AbstractValue | undefined {
    const intrinsic = intrinsicNamedValue(key, site);
    if (intrinsic !== undefined || !isPackageSource(site.getSourceFile())) {
        return intrinsic;
    }
    return isHostObjectName(key) || isDeclaredGlobal(key, site) ? undefined : evaluated(undefined);
}

function globalObjectValue(identifier: Identifier): AbstractValue | undefined {
    return identifier.getText() === 'globalThis' && resolvesToGlobal(identifier)
        ? evaluationEnvironmentOf(identifier.getSourceFile()).globalObject
        : undefined;
}

export function globalValue(identifier: Identifier): AbstractValue | undefined {
    return intrinsicGlobalValue(identifier) ?? globalObjectValue(identifier);
}
