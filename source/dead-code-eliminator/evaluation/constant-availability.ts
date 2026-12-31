import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Expression,
    type Identifier,
    type ParameterDeclaration,
    type VariableDeclaration
} from 'ts-morph';
import { isIncludedIn } from 'remeda';
import { declarationOf } from './resolved-declaration.ts';
import { intrinsicUndefined } from './global-reference.ts';
import { evaluated } from './primitive-value.ts';
import type { AbstractValue } from './abstract-value.ts';
import { lexicalStatement, constantStatement, type KnownConstants } from './constant-binding.ts';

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

function constantIsAvailable(
    declaration: VariableDeclaration,
    read: Identifier,
    evaluationRoot: TypeScriptMorphNode
): boolean {
    if (constantDominatesRead(declaration, read)) {
        return true;
    }
    return TypeScriptMorphNode.isSourceFile(constantStatement(declaration)?.getParent()) &&
        constantDominatesRead(declaration, evaluationRoot);
}

export function constantValueFor(
    read: Identifier,
    values: KnownConstants,
    evaluationRoot: TypeScriptMorphNode
): AbstractValue | undefined {
    if (intrinsicUndefined(read)) {
        return evaluated(undefined);
    }
    const declaration = declarationOf(read)?.asKind(SyntaxKind.VariableDeclaration);
    if (declaration === undefined || !constantIsAvailable(declaration, read, evaluationRoot)) {
        return undefined;
    }
    return values.get(declaration);
}
