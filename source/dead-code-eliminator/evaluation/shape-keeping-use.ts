import { constant } from 'remeda';
import { Node as TypeScriptMorphNode, type Expression, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import { expressionWithWrappers } from '../expression-unwrapping.ts';
import { expressionIsWriteTarget } from '../transform/expression-write.ts';
import { globalPathOf } from './global-path.ts';
import { importedCallIsPure } from './imported-value.ts';

export type ShapeKeepingUse = (
    reference: TypeScriptMorphNodeType,
    parent: TypeScriptMorphNodeType | undefined
) => boolean;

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

export function readsProperty(
    reference: TypeScriptMorphNodeType,
    parent: TypeScriptMorphNodeType | undefined
): boolean {
    return memberRead(reference, parent) !== undefined;
}

export function readsUncalledProperty(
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

export function iterates(parent: TypeScriptMorphNodeType | undefined): boolean {
    return TypeScriptMorphNode.isSpreadElement(parent) || TypeScriptMorphNode.isForOfStatement(parent);
}

export function passesToIterableConstructor(
    reference: TypeScriptMorphNodeType,
    parent: TypeScriptMorphNodeType | undefined
): boolean {
    if (!TypeScriptMorphNode.isNewExpression(parent) || !parent.getArguments().includes(reference)) {
        return false;
    }
    const path = globalPathOf(parent.getExpression(), constant(undefined));
    return path !== undefined && [ 'Set', 'Map', 'WeakSet', 'WeakMap' ].includes(path.join('.'));
}

export function passesToPureCall(parent: TypeScriptMorphNodeType | undefined): boolean {
    return TypeScriptMorphNode.isCallExpression(parent) && importedCallIsPure(parent);
}
