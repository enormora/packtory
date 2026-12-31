import { constant } from 'remeda';
import {
    Node as TypeScriptMorphNode,
    type Expression,
    type Identifier,
    type Node as TypeScriptMorphNodeType
} from 'ts-morph';
import { expressionWithWrappers, unwrapExpression } from '../expression-unwrapping.ts';
import { bindingReferenceTargets, referenceAliasName, referenceDeclaresBinding } from '../reference-target.ts';
import { expressionIsWriteTarget } from '../transform/expression-write.ts';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { constantDominatesRead } from './constant-availability.ts';
import { globalPathOf } from './global-path.ts';
import { importedCallIsPure } from './imported-value.ts';
import { bindingDeclarationsOf } from './global-reference.ts';

type ShapeKeepingUse = (reference: TypeScriptMorphNodeType, parent: TypeScriptMorphNodeType | undefined) => boolean;

function constantArrayName(identifier: Identifier): Identifier | undefined {
    const [ declaration ] = bindingDeclarationsOf(identifier);
    if (!TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        return undefined;
    }
    const name = declaration.getNameNode();
    const initializer = unwrapExpression(declaration.getInitializer());
    const arrayBinding = TypeScriptMorphNode.isIdentifier(name) &&
        TypeScriptMorphNode.isArrayLiteralExpression(initializer);
    return arrayBinding && constantDominatesRead(declaration, identifier)
        ? name
        : undefined;
}

function memberIsWritten(member: Expression): boolean {
    return expressionIsWriteTarget(member) ||
        TypeScriptMorphNode.isDeleteExpression(expressionWithWrappers(member).getParent());
}

function memberRead(
    reference: TypeScriptMorphNodeType,
    parent: TypeScriptMorphNodeType | undefined
): Expression | undefined {
    const isMember = TypeScriptMorphNode.isPropertyAccessExpression(parent) ||
        TypeScriptMorphNode.isElementAccessExpression(parent);
    return isMember && parent.getExpression() === reference && !memberIsWritten(parent) ? parent : undefined;
}

function readsProperty(reference: TypeScriptMorphNodeType, parent: TypeScriptMorphNodeType | undefined): boolean {
    return memberRead(reference, parent) !== undefined;
}

function readsUncalledProperty(
    reference: TypeScriptMorphNodeType,
    parent: TypeScriptMorphNodeType | undefined
): boolean {
    const member = memberRead(reference, parent);
    if (member === undefined) {
        return false;
    }
    const outer = expressionWithWrappers(member);
    const caller = outer.getParent();
    return !TypeScriptMorphNode.isCallExpression(caller) || caller.getExpression() !== outer;
}

function iterates(parent: TypeScriptMorphNodeType | undefined): boolean {
    return TypeScriptMorphNode.isSpreadElement(parent) || TypeScriptMorphNode.isForOfStatement(parent);
}

function passesToIterableConstructor(
    reference: TypeScriptMorphNodeType,
    parent: TypeScriptMorphNodeType | undefined
): boolean {
    if (!TypeScriptMorphNode.isNewExpression(parent) || !parent.getArguments().includes(reference)) {
        return false;
    }
    const path = globalPathOf(parent.getExpression(), constant(undefined));
    return path !== undefined && [ 'Set', 'Map', 'WeakSet', 'WeakMap' ].includes(path.join('.'));
}

function referenceKeepsShape(
    reference: TypeScriptMorphNodeType,
    keepsShape: ShapeKeepingUse,
    followAlias: (alias: Identifier) => boolean
): boolean {
    if (referenceDeclaresBinding(reference)) {
        return true;
    }
    const alias = referenceAliasName(reference);
    if (alias !== undefined) {
        return followAlias(alias);
    }
    const outer = expressionWithWrappers(reference);
    return keepsShape(outer, outer.getParent());
}

function passesToPureCall(parent: TypeScriptMorphNodeType | undefined): boolean {
    return TypeScriptMorphNode.isCallExpression(parent) && importedCallIsPure(parent);
}

function constantKeepsShape(name: Identifier, keepsShape: ShapeKeepingUse): boolean {
    const pending = new Set(bindingReferenceTargets(name));
    function followAlias(alias: Identifier): boolean {
        for (const reference of bindingReferenceTargets(alias)) {
            pending.add(reference);
        }
        return true;
    }
    for (const reference of pending) {
        if (!referenceKeepsShape(reference, keepsShape, followAlias)) {
            return false;
        }
    }
    return true;
}

export function constantArrayStaysIterable(name: Identifier): boolean {
    return constantKeepsShape(name, function (reference, parent) {
        return iterates(parent) || readsProperty(reference, parent) || passesToIterableConstructor(reference, parent) ||
            passesToPureCall(parent);
    });
}

export function constantObjectStaysSpreadSafe(name: Identifier): boolean {
    return constantKeepsShape(name, function (reference, parent) {
        return TypeScriptMorphNode.isSpreadAssignment(parent) || readsUncalledProperty(reference, parent) ||
            passesToPureCall(parent);
    });
}

export function iterableArrayBindingValue(identifier: Identifier): AbstractValue | undefined {
    const name = constantArrayName(identifier);
    return name !== undefined && constantArrayStaysIterable(name) ? opaqueResult('array') : undefined;
}
