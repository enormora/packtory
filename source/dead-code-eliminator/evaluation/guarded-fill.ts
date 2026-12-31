import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Identifier,
    type IfStatement,
    type Node as TypeScriptMorphNodeType,
    type VariableDeclaration
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { declarationOf } from './resolved-declaration.ts';
import type { FillGuard } from './state-journal.ts';
import { constDeclarationOf } from './const-declaration.ts';

type Membership = { readonly collection: VariableDeclaration; readonly key: VariableDeclaration; };

function membershipCall(node: TypeScriptMorphNodeType | undefined): Membership | undefined {
    if (!TypeScriptMorphNode.isCallExpression(node)) {
        return undefined;
    }
    const callee = node.getExpression();
    const collection = TypeScriptMorphNode.isPropertyAccessExpression(callee)
        ? constDeclarationOf(callee.getExpression())
        : undefined;
    const key = constDeclarationOf(node.getArguments()[0]);
    return collection === undefined || key === undefined ? undefined : { collection, key };
}

function isGuardUse(identifier: Identifier): boolean {
    const parent = identifier.getParentOrThrow();
    if (TypeScriptMorphNode.isIfStatement(parent)) {
        return true;
    }
    const call = parent.getParent();
    const isMembershipCallee = TypeScriptMorphNode.isPropertyAccessExpression(parent) &&
        [ 'add', 'has' ].includes(parent.getName());
    return isMembershipCallee && TypeScriptMorphNode.isCallExpression(call) && call.getExpression() === parent;
}

function isExported(declaration: VariableDeclaration): boolean {
    return Array.from(declaration.getSourceFile().getExportedDeclarations().values()).some(function (exported) {
        return exported.includes(declaration);
    });
}

function collectionStaysPrivate(collection: VariableDeclaration): boolean {
    const name = collection.getNameNode();
    const references = collection.getSourceFile().getDescendantsOfKind(SyntaxKind.Identifier).filter(
        function (identifier) {
            return identifier !== name && declarationOf(identifier) === collection;
        }
    );
    return !isExported(collection) && references.every(isGuardUse);
}

function negatedOperand(statement: IfStatement): TypeScriptMorphNodeType | undefined {
    const condition = unwrapExpression(statement.getExpression());
    const isNegation = TypeScriptMorphNode.isPrefixUnaryExpression(condition) &&
        condition.getOperatorToken() === SyntaxKind.ExclamationToken;
    return isNegation ? unwrapExpression(condition.getOperand()) : undefined;
}

function testsMembership(guard: IfStatement, membership: Membership): boolean {
    const tested = membershipCall(negatedOperand(guard));
    return tested?.collection === membership.collection && tested.key === membership.key;
}

function guardingStatement(add: TypeScriptMorphNodeType, membership: Membership): IfStatement | undefined {
    const guard = add.getFirstAncestorByKind(SyntaxKind.IfStatement);
    if (guard === undefined) {
        return undefined;
    }
    return testsMembership(guard, membership) && add.getAncestors().includes(guard.getThenStatement())
        ? guard
        : undefined;
}

function isFunctionScope(node: TypeScriptMorphNodeType): boolean {
    return TypeScriptMorphNode.isFunctionDeclaration(node) || TypeScriptMorphNode.isFunctionExpression(node) ||
        TypeScriptMorphNode.isArrowFunction(node) || TypeScriptMorphNode.isMethodDeclaration(node);
}

function findFillGuard(site: TypeScriptMorphNodeType): FillGuard | undefined {
    const membership = membershipCall(site);
    const isPrivateMembership = membership !== undefined && collectionStaysPrivate(membership.collection);
    const guard = isPrivateMembership ? guardingStatement(site, membership) : undefined;
    const scope = guard?.getFirstAncestor(isFunctionScope);
    return scope === undefined ? undefined : { scope };
}

const fillGuards = new WeakMap<TypeScriptMorphNodeType, { readonly guard: FillGuard | undefined; }>();

export function fillGuardAt(site: TypeScriptMorphNodeType): FillGuard | undefined {
    const known = fillGuards.get(site) ?? { guard: findFillGuard(site) };
    fillGuards.set(site, known);
    return known.guard;
}
