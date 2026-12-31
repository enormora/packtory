import {
    Node as TypeScriptMorphNode,
    type Identifier,
    type Node as TypeScriptMorphNodeType
} from 'ts-morph';
import { expressionWithWrappers, unwrapExpression } from '../expression-unwrapping.ts';
import { bindingReferenceTargets, referenceAliasName, referenceDeclaresBinding } from '../reference-target.ts';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { constantDominatesRead } from './constant-availability.ts';
import { bindingDeclarationsOf } from './global-reference.ts';
import {
    readsProperty,
    readsUncalledProperty,
    iterates,
    passesToIterableConstructor,
    passesToPureCall,
    type ShapeKeepingUse
} from './shape-keeping-use.ts';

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
