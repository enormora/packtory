import { SyntaxKind, type Expression, type Identifier, type Node as TypeScriptMorphNodeType, type ts } from 'ts-morph';
import { hasDynamicScope } from './dynamic-scope.ts';
import { referenceDeclaresBinding } from './reference-target.ts';
import { referenceTarget, readBindingReferences, type BindingReference } from './binding-references.ts';

export type ReferenceObserver = (reference: TypeScriptMorphNodeType) => boolean;
export type RuntimeCallProof = (expression: Expression) => boolean;

export function referenceIsModuleBinding(reference: TypeScriptMorphNodeType): boolean {
    const kind = reference.getParent()?.getKind();
    return kind === SyntaxKind.ImportSpecifier || kind === SyntaxKind.ExportSpecifier ||
        kind === SyntaxKind.ImportClause;
}

function referencePreservesBinding(reference: BindingReference, name: Identifier): boolean {
    if (!reference.isWriteAccess) {
        return true;
    }
    const node = referenceTarget(reference);
    return node === name || referenceDeclaresBinding(node) || referenceIsModuleBinding(node);
}

type StabilityResults = WeakMap<ts.Node, { readonly stable: boolean; }>;

const stabilityResults = new WeakMap<ts.SourceFile, StabilityResults>();

function referencesPreserveBinding(name: Identifier): boolean {
    return !hasDynamicScope(name.getSourceFile()) && readBindingReferences(name).every(function (reference) {
        return referencePreservesBinding(reference, name);
    });
}

export function bindingValueIsStable(name: Identifier): boolean {
    const snapshot = name.getSourceFile().compilerNode;
    const results = stabilityResults.get(snapshot) ?? new WeakMap<ts.Node, { readonly stable: boolean; }>();
    stabilityResults.set(snapshot, results);
    const result = results.get(name.compilerNode) ?? { stable: referencesPreserveBinding(name) };
    results.set(name.compilerNode, result);
    return result.stable;
}
