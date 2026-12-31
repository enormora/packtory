import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type Node as TypeScriptMorphNodeType,
    type VariableDeclaration
} from 'ts-morph';
import { declarationOf } from './resolved-declaration.ts';

export function constDeclarationOf(node: TypeScriptMorphNodeType | undefined): VariableDeclaration | undefined {
    const declaration = TypeScriptMorphNode.isIdentifier(node) ? declarationOf(node) : undefined;
    const list = declaration?.getParent();
    const isConst = TypeScriptMorphNode.isVariableDeclarationList(list) &&
        list.getDeclarationKind() === VariableDeclarationKind.Const;
    return isConst && TypeScriptMorphNode.isVariableDeclaration(declaration) ? declaration : undefined;
}
