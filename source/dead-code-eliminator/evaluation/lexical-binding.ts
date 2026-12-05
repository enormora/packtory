import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    VariableDeclarationKind,
    type Expression,
    type ParameterDeclaration,
    type VariableDeclaration,
    type VariableStatement
} from 'ts-morph';
import { isIncludedIn } from 'remeda';
import { declarationOf } from './global-reference.ts';

function lexicalStatement(declaration: VariableDeclaration): VariableStatement | undefined {
    const statement = declaration.getVariableStatement();
    if (
        statement === undefined || statement.isAmbient() ||
        ![ VariableDeclarationKind.Const, VariableDeclarationKind.Let ].includes(statement.getDeclarationKind())
    ) {
        return undefined;
    }
    return statement;
}

export function constantStatement(declaration: VariableDeclaration): VariableStatement | undefined {
    const statement = lexicalStatement(declaration);
    return statement?.getDeclarationKind() === VariableDeclarationKind.Const
        ? statement
        : undefined;
}

export function constantInitializer(declaration: VariableDeclaration): Expression | undefined {
    const name = declaration.getNameNode();
    if (!TypeScriptMorphNode.isIdentifier(name)) {
        return undefined;
    }
    return constantStatement(declaration) === undefined ? undefined : declaration.getInitializer();
}

function sameActivation(declaration: ParameterDeclaration | VariableDeclaration, read: TypeScriptMorphNode): boolean {
    const declarationScope = declaration.getFirstAncestor(TypeScriptMorphNode.isFunctionLikeDeclaration);
    const readScope = read.getFirstAncestor(TypeScriptMorphNode.isFunctionLikeDeclaration);
    return declarationScope === readScope;
}

function lexicalDeclarationScope(declaration: VariableDeclaration): TypeScriptMorphNode | undefined {
    const scope = lexicalStatement(declaration)?.getParent();
    return TypeScriptMorphNode.isSourceFile(scope) || TypeScriptMorphNode.isBlock(scope) ? scope : undefined;
}

function lexicalBindingDominatesRead(declaration: VariableDeclaration, read: TypeScriptMorphNode): boolean {
    const scope = lexicalDeclarationScope(declaration);
    const ancestors = read.getAncestors();
    return sameActivation(declaration, read) && read.getStart() > declaration.getEnd() &&
        isIncludedIn(scope, ancestors);
}

export function constantDominatesRead(declaration: VariableDeclaration, read: TypeScriptMorphNode): boolean {
    return constantStatement(declaration) !== undefined && lexicalBindingDominatesRead(declaration, read);
}

function parameterIsInitializedAtRead(declaration: ParameterDeclaration, read: Expression): boolean {
    const initializingParameter = read.getFirstAncestorByKind(SyntaxKind.Parameter);
    return sameActivation(declaration, read) &&
        (initializingParameter === undefined || declaration.getChildIndex() < initializingParameter.getChildIndex());
}

export function localReadHasNoEffects(expression: Expression): boolean {
    if (!TypeScriptMorphNode.isIdentifier(expression)) {
        return false;
    }
    const declaration = declarationOf(expression);
    if (TypeScriptMorphNode.isParameterDeclaration(declaration)) {
        return parameterIsInitializedAtRead(declaration, expression);
    }
    return TypeScriptMorphNode.isVariableDeclaration(declaration) &&
        lexicalBindingDominatesRead(declaration, expression);
}
