import { Node as TypeScriptMorphNode, SyntaxKind, type Identifier, type SourceFile } from 'ts-morph';
import { bindingHasOnlyUses } from '../binding-uses.ts';

export type AnalyzedReferences = {
    readonly analyzedFiles: ReadonlySet<SourceFile>;
    readonly references: (name: Identifier) => readonly (TypeScriptMorphNode | undefined)[];
};

function isModuleExportReference(reference: TypeScriptMorphNode): boolean {
    const parent = reference.getParent();
    return TypeScriptMorphNode.isStringLiteral(reference) && TypeScriptMorphNode.isExportSpecifier(parent) ||
        reference.getKind() === SyntaxKind.DefaultKeyword && TypeScriptMorphNode.isExportAssignment(parent);
}

function isAnalyzedReference(
    reference: TypeScriptMorphNode | undefined,
    analyzedFiles: ReadonlySet<SourceFile>
): reference is TypeScriptMorphNode {
    if (reference === undefined || !analyzedFiles.has(reference.getSourceFile())) {
        return false;
    }
    return TypeScriptMorphNode.isIdentifier(reference) || isModuleExportReference(reference);
}

export function checkedReferences(
    name: Identifier,
    declaration: TypeScriptMorphNode,
    context: AnalyzedReferences
): readonly TypeScriptMorphNode[] | undefined {
    const raw = context.references(name);
    const references = raw.filter(function (reference) {
        return isAnalyzedReference(reference, context.analyzedFiles);
    });
    return references.length === raw.length && bindingHasOnlyUses(name, declaration, new Set(references))
        ? references
        : undefined;
}
