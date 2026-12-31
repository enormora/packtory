import { Node as TypeScriptMorphNode, type Identifier } from 'ts-morph';
import { hasDynamicScope } from '../dynamic-scope.ts';
import { constantStatement } from '../evaluation/constant-binding.ts';
import {
    allNamespaceProperties,
    mergeNamespaceDemand,
    noNamespaceProperties,
    type NamespaceDemand,
    type NamespaceDemandLookup
} from './namespace-demand.ts';
import { checkedReferences, type AnalyzedReferences } from './namespace-binding-references.ts';
import { referenceDemand } from './namespace-reference-demand.ts';
import type { NamespaceDeclaration } from './namespace-declaration.ts';
import { bindingName } from './namespace-binding-name.ts';

export type NamespaceBindingContext = AnalyzedReferences & NamespaceDemandLookup & {
    readonly isObserved: (reference: TypeScriptMorphNode) => boolean;
};

function initialDemand(
    declaration: NamespaceDeclaration,
    name: Identifier,
    context: NamespaceBindingContext
): NamespaceDemand | undefined {
    if (!TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        return noNamespaceProperties;
    }
    const statement = constantStatement(declaration);
    if (statement === undefined) {
        return undefined;
    }
    return statement.hasExportKeyword()
        ? context.exported(declaration.getSourceFile(), name.getText())
        : noNamespaceProperties;
}

export function namespaceBindingDemand(
    declaration: NamespaceDeclaration,
    context: NamespaceBindingContext
): NamespaceDemand {
    const name = bindingName(declaration);
    if (
        !TypeScriptMorphNode.isIdentifier(name) || !context.analyzedFiles.has(declaration.getSourceFile()) ||
        hasDynamicScope(declaration.getSourceFile())
    ) {
        return allNamespaceProperties;
    }
    const initial = initialDemand(declaration, name, context);
    if (initial === undefined) {
        return allNamespaceProperties;
    }
    const references = checkedReferences(name, declaration, context);
    if (references === undefined) {
        return allNamespaceProperties;
    }
    return references.filter(context.isObserved).reduce(function (demand, reference) {
        return mergeNamespaceDemand(demand, referenceDemand(reference, context));
    }, initial);
}
