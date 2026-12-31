import { SyntaxKind, type Statement, type Node as TypeScriptMorphNode } from 'ts-morph';
import { isIncludedIn } from 'remeda';
import type { NonEmptyTuple } from 'type-fest';

const namedDeclarationKinds: NonEmptyTuple<SyntaxKind> = [
    SyntaxKind.FunctionDeclaration,
    SyntaxKind.ClassDeclaration,
    SyntaxKind.InterfaceDeclaration,
    SyntaxKind.TypeAliasDeclaration,
    SyntaxKind.EnumDeclaration,
    SyntaxKind.ModuleDeclaration
];

export type NamedStatement = Statement & { readonly getName: () => string | undefined; };

export function isNamedDeclaration(node: TypeScriptMorphNode): node is NamedStatement {
    return isIncludedIn(node.getKind(), namedDeclarationKinds);
}
