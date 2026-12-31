import type { Identifier, Node as TypeScriptMorphNodeType } from 'ts-morph';
import { referenceMayUseBinding } from './reference-target.ts';
import type { ReferenceObserver } from './binding-stability.ts';
import { identifierOf, type BindingName } from './binding-name.ts';
import { bindingReferenceTargets } from './binding-references.ts';

export function bindingReferencesOnlyObserveValue(name: Identifier, observe: ReferenceObserver): boolean {
    return bindingReferenceTargets(name).every(observe);
}

export function bindingHasOnlyUses(
    name: BindingName,
    declaration: TypeScriptMorphNodeType,
    allowed: ReadonlySet<TypeScriptMorphNodeType>
): boolean {
    const identifier = identifierOf(name);
    if (identifier === undefined) {
        return false;
    }
    const declarations = identifier.getSymbol()?.getDeclarations();
    return declarations?.length === 1 && declarations[0] === declaration &&
        bindingReferencesOnlyObserveValue(identifier, function (reference) {
            return reference === identifier || allowed.has(reference) ||
                !referenceMayUseBinding(reference, declaration);
        });
}
