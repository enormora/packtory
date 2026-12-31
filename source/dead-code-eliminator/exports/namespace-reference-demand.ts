import { Node as TypeScriptMorphNode, SyntaxKind } from 'ts-morph';
import { namespaceDeclarationOf, type NamespaceDeclaration } from './namespace-declaration.ts';
import type { NamespaceDemand, NamespaceDemandLookup } from './namespace-demand.ts';

function declarationNamedBy(reference: TypeScriptMorphNode): NamespaceDeclaration | undefined {
    const declaration = namespaceDeclarationOf(reference.getParent());
    return TypeScriptMorphNode.isVariableDeclaration(declaration) && declaration.getNameNode() !== reference
        ? undefined
        : declaration;
}

export function referenceDemand(reference: TypeScriptMorphNode, context: NamespaceDemandLookup): NamespaceDemand {
    const parent = reference.getParent();
    if (reference.getKind() === SyntaxKind.DefaultKeyword && TypeScriptMorphNode.isExportAssignment(parent)) {
        return context.exported(parent.getSourceFile(), 'default');
    }
    const declaration = declarationNamedBy(reference);
    return declaration === undefined ? context.expression(reference) : context.binding(declaration);
}
