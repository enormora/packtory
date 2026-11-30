import {
    Node as TypeScriptMorphNode,
    ScriptKind,
    SyntaxKind,
    type NoSubstitutionTemplateLiteral,
    type SourceFile,
    type StringLiteral
} from 'ts-morph';

export type ModuleReferenceLiteral = NoSubstitutionTemplateLiteral | StringLiteral;

function isTypeImportLiteral(literal: ModuleReferenceLiteral): boolean {
    const parent = literal.getParent();
    const container = parent.getParent();
    return TypeScriptMorphNode.isStringLiteral(literal) && TypeScriptMorphNode.isLiteralTypeNode(parent) &&
        TypeScriptMorphNode.isImportTypeNode(container) && container.getArgument() === parent;
}

function isDynamicImportLiteral(literal: ModuleReferenceLiteral): boolean {
    const call = literal.getParentIfKind(SyntaxKind.CallExpression);
    return call?.getExpression().getKind() === SyntaxKind.ImportKeyword && call.getArguments()[0] === literal;
}

function isModuleReferenceLiteral(literal: ModuleReferenceLiteral): boolean {
    const parentKind = literal.getParent().getKind();
    return parentKind === SyntaxKind.ImportDeclaration || parentKind === SyntaxKind.ExportDeclaration ||
        parentKind === SyntaxKind.ExternalModuleReference || isTypeImportLiteral(literal) ||
        isDynamicImportLiteral(literal);
}

export function getDirectModuleReferenceLiterals(source: Readonly<SourceFile>): readonly ModuleReferenceLiteral[] {
    const kind = source.getScriptKind();
    if (kind !== ScriptKind.TS && kind !== ScriptKind.TSX) {
        return source.getImportStringLiterals();
    }
    const literals: ModuleReferenceLiteral[] = [];
    source.forEachDescendant(function (node) {
        if (
            (TypeScriptMorphNode.isStringLiteral(node) || TypeScriptMorphNode.isNoSubstitutionTemplateLiteral(node)) &&
            isModuleReferenceLiteral(node)
        ) {
            literals.push(node);
        }
    });
    return literals;
}
