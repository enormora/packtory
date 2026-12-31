import { Node as TypeScriptMorphNode, SyntaxKind } from 'ts-morph';
import { importBindingOf } from '../import-binding.ts';
import type { NamespaceDemand, NamespaceDemandLookup } from './namespace-demand.ts';

function declaresBinding(reference: TypeScriptMorphNode): boolean {
    const parent = reference.getParent();
    return importBindingOf(parent) !== undefined ||
        TypeScriptMorphNode.isVariableDeclaration(parent) && parent.getNameNode() === reference;
}

export function referenceDemand(reference: TypeScriptMorphNode, context: NamespaceDemandLookup): NamespaceDemand {
    const parent = reference.getParent();
    if (reference.getKind() === SyntaxKind.DefaultKeyword && TypeScriptMorphNode.isExportAssignment(parent)) {
        return context.exported(parent.getSourceFile(), 'default');
    }
    return declaresBinding(reference) ? context.binding(reference.getParentOrThrow()) : context.expression(reference);
}
