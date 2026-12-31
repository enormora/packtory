import { Node as TypeScriptMorphNode } from 'ts-morph';
import { builderCallIsPure } from '../liveness/builder-return.ts';
import { opaqueResult, type AbstractValue, type Closure } from './abstract-value.ts';
import { isPackageSource } from './package-export.ts';

export function annotatedPackageClosureValue(closure: Closure): AbstractValue | undefined {
    const declaration = closure.closure;
    const isAccessor = TypeScriptMorphNode.isGetAccessorDeclaration(declaration) ||
        TypeScriptMorphNode.isSetAccessorDeclaration(declaration);
    return !isAccessor && isPackageSource(declaration.getSourceFile()) && builderCallIsPure(declaration)
        ? opaqueResult('value')
        : undefined;
}
