import {
    Node as TypeScriptMorphNode,
    type Identifier,
    type ReferenceEntry,
    type Node as TypeScriptMorphNodeType
} from 'ts-morph';
import { hasDynamicScope } from './dynamic-scope.ts';
import {
    referenceIsModuleBinding,
    referenceDeclaresBinding,
    referenceMayUseBinding,
    referenceTarget,
    bindingReferenceTargets,
    readBindingReferences
} from './reference-target.ts';

function referencePreservesBinding(reference: ReferenceEntry, name: Identifier): boolean {
    if (!reference.isWriteAccess()) {
        return true;
    }
    const node = referenceTarget(reference);
    return node === name || referenceDeclaresBinding(node) || referenceIsModuleBinding(node);
}

export function bindingValueIsStable(name: Identifier): boolean {
    return !hasDynamicScope(name.getSourceFile()) && readBindingReferences(name).every(function (reference) {
        return referencePreservesBinding(reference, name);
    });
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
        bindingReferenceTargets(name).every(function (reference) {
            return reference === name || allowed.has(reference) || !referenceMayUseBinding(reference, declaration);
        });
}
