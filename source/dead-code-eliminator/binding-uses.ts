import { Node as TypeScriptMorphNode, type Identifier, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import { referenceMayUseBinding, bindingReferenceTargets } from './reference-target.ts';
import type { ReferenceObserver } from './binding-stability.ts';

export function bindingReferencesOnlyObserveValue(name: Identifier, observe: ReferenceObserver): boolean {
    return bindingReferenceTargets(name).every(observe);
}

export function bindingHasOnlyUses(
    name: TypeScriptMorphNodeType,
    declaration: TypeScriptMorphNodeType,
    allowed: ReadonlySet<TypeScriptMorphNodeType>
): boolean {
    if (!TypeScriptMorphNode.isIdentifier(name)) {
        return false;
    }
    const symbol = name.getSymbol();
    if (symbol === undefined) {
        return false;
    }
    const [ first, additional ] = symbol.getDeclarations();
    return first === declaration && additional === undefined &&
        bindingReferencesOnlyObserveValue(name, function (reference) {
            return reference === name || allowed.has(reference) || !referenceMayUseBinding(reference, declaration);
        });
}
