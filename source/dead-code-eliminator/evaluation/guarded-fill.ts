import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Identifier,
    type IfStatement,
    type Node as TypeScriptMorphNodeType,
    type VariableDeclaration
} from 'ts-morph';
import { isDefined } from 'remeda';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { Allocation } from './abstract-value.ts';
import { declarationOf } from './evaluation-context.ts';
import { cellChangeIsUnobservable } from './identity-tracking-binding.ts';
import { wasInstalledAsPrototype } from './object-model.ts';
import type { FillGuard, StateJournal } from './state-journal.ts';
import { constDeclarationOf } from './const-declaration.ts';
import { prototypesStayPrivate } from './prototype-exposure.ts';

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

export function changesAreUnobservable(journal: StateJournal, allocation: Allocation): boolean {
    const { altersExistingState, cellChanges, slotAdditions, entryAdditions } = journal.changes();
    const guards = entryAdditions.map(function ({ guard }) {
        return guard;
    });
    const scopes = guards.filter(isDefined).map(function ({ scope }) {
        return scope;
    });
    const fills = [ ...slotAdditions, ...entryAdditions ];
    const fillsStayPrivate = fills.length === 0 || guards.every(isDefined) && prototypesStayPrivate(scopes);
    const slotsAreInstalledFirst = slotAdditions.every(function ({ record, writtenFirst }) {
        return writtenFirst && wasInstalledAsPrototype(record);
    });
    const cellsStayUnobservable = cellChanges.every(function (change) {
        return cellChangeIsUnobservable(change, allocation);
    });
    return !altersExistingState && fillsStayPrivate && slotsAreInstalledFirst && cellsStayUnobservable;
}
