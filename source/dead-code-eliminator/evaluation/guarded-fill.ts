import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    VariableDeclarationKind,
    type Expression,
    type Identifier,
    type IfStatement,
    type Node as TypeScriptMorphNodeType,
    type SourceFile,
    type VariableDeclaration
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { objectOfResult, type AllocatedRecord } from './abstract-value.ts';
import { declarationOf } from './evaluation-context.ts';
import { resolvesToGlobal } from './global-reference.ts';
import { isPackageSource } from './package-export.ts';
import { packageRootOf } from './package-module-graph.ts';
import type { FillGuard, StateJournal } from './state-journal.ts';
import { createReachability } from './state-root-reachability.ts';

type Membership = { readonly collection: VariableDeclaration; readonly key: VariableDeclaration; };

function constDeclarationOf(node: TypeScriptMorphNodeType | undefined): VariableDeclaration | undefined {
    const declaration = TypeScriptMorphNode.isIdentifier(node) ? declarationOf(node) : undefined;
    const list = declaration?.getParent();
    const isConst = TypeScriptMorphNode.isVariableDeclarationList(list) &&
        list.getDeclarationKind() === VariableDeclarationKind.Const;
    return isConst && TypeScriptMorphNode.isVariableDeclaration(declaration) ? declaration : undefined;
}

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

function isWriteTarget(access: TypeScriptMorphNodeType): boolean {
    const parent = access.getParent();
    return TypeScriptMorphNode.isBinaryExpression(parent) && parent.getLeft() === access &&
        parent.getOperatorToken().getKind() === SyntaxKind.EqualsToken;
}

function isConstructorRead(node: Expression | undefined): boolean {
    const read = unwrapExpression(node);
    return TypeScriptMorphNode.isPropertyAccessExpression(read) && read.getName() === 'constructor';
}

function isInstanceConstructor(receiver: Expression): boolean {
    return isConstructorRead(receiver) || isConstructorRead(constDeclarationOf(receiver)?.getInitializer());
}

function exposesPrototypeThrough(receiver: Expression): boolean {
    const isBuiltIn = TypeScriptMorphNode.isIdentifier(receiver) && resolvesToGlobal(receiver);
    return !isBuiltIn && !isInstanceConstructor(receiver);
}

function exposesPrototype(node: TypeScriptMorphNodeType): boolean {
    if (TypeScriptMorphNode.isPropertyAccessExpression(node)) {
        return node.getName() === 'prototype' && !isWriteTarget(node) && exposesPrototypeThrough(node.getExpression());
    }
    return TypeScriptMorphNode.isStringLiteral(node) && node.getLiteralValue() === 'prototype';
}

function scannedSources(guard: FillGuard): readonly SourceFile[] {
    const root = packageRootOf(guard.scope.getSourceFile());
    return guard.scope.getProject().getSourceFiles().filter(function (source) {
        return !source.isDeclarationFile() && (!isPackageSource(source) || packageRootOf(source) === root);
    });
}

function exposesPackagePrototype(
    node: TypeScriptMorphNodeType,
    source: SourceFile,
    reachesPackage: (node: TypeScriptMorphNodeType) => boolean
): boolean {
    const exposure = TypeScriptMorphNode.isStringLiteral(node) ? node.getParentOrThrow() : node;
    return exposesPrototype(node) && (isPackageSource(source) || reachesPackage(exposure));
}

function scanPrototypeExposure(guard: FillGuard): boolean {
    const reachesPackage = createReachability(packageRootOf(guard.scope.getSourceFile()));
    return scannedSources(guard).every(function (source) {
        return source.getDescendants().every(function (node) {
            return !exposesPackagePrototype(node, source, reachesPackage) || node.getAncestors().includes(guard.scope);
        });
    });
}

const privatePrototypes = new WeakMap<TypeScriptMorphNodeType, { readonly isPrivate: boolean; }>();

function prototypesStayPrivate(guard: FillGuard): boolean {
    const known = privatePrototypes.get(guard.scope) ?? { isPrivate: scanPrototypeExposure(guard) };
    privatePrototypes.set(guard.scope, known);
    return known.isPrivate;
}

function isConstructorPrototype(record: AllocatedRecord): boolean {
    const owner = record.ownSlot('constructor')?.value;
    const ownerObject = owner === undefined ? undefined : objectOfResult(owner);
    const prototype = ownerObject?.ownSlot('prototype')?.value;
    return prototype !== undefined && objectOfResult(prototype) === record;
}

export function changesAreUnobservable(journal: StateJournal): boolean {
    const { altersExistingState, slotAdditions, entryAdditions } = journal.changes();
    const guardedKeys = new Set(entryAdditions.map(function ({ key }) {
        return key;
    }));
    const guardsHold = entryAdditions.every(function ({ guard }) {
        return guard !== undefined && prototypesStayPrivate(guard);
    });
    return !altersExistingState && guardsHold && slotAdditions.every(function ({ record, writtenFirst }) {
        return writtenFirst && guardedKeys.has(record) && isConstructorPrototype(record);
    });
}
