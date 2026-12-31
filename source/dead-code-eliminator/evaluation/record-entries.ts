import {
    Node as TypeScriptMorphNode,
    type GetAccessorDeclaration,
    type MethodDeclaration,
    type ObjectLiteralElementLike,
    type ObjectLiteralExpression,
    type PropertyAssignment,
    type SetAccessorDeclaration,
    type ShorthandPropertyAssignment
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { isPrimitiveResult, isRecordResult, type AbstractValue, type ObjectPrototype } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { createClosureValue } from './function-object.ts';
import { evaluatePropertyKey } from './property-key-evaluation.ts';

type DataEntry = { readonly kind: 'data'; readonly key: string; readonly value: AbstractValue; };
export type AccessorEntry = {
    readonly kind: 'getter' | 'setter';
    readonly key: string;
    readonly value: AbstractValue;
};
type PrototypeEntry = { readonly kind: 'prototype'; readonly value: AbstractValue; };
type SpreadEntry = { readonly kind: 'spread'; readonly value: AbstractValue; };
type NamedProperty = GetAccessorDeclaration | MethodDeclaration | PropertyAssignment | SetAccessorDeclaration;

export type MemberEntry = AccessorEntry | DataEntry | SpreadEntry;
type RecordEntry = MemberEntry | PrototypeEntry;
type RecordLayout = { readonly prototype: ObjectPrototype | 'invalid'; readonly members: readonly MemberEntry[]; };

function shorthandEntry(property: ShorthandPropertyAssignment, context: EvaluationContext): RecordEntry | undefined {
    const value = context.evaluate(property.getNameNode(), context);
    return value === undefined ? undefined : { kind: 'data', key: property.getNameNode().compilerNode.text, value };
}

function assignedEntry(property: PropertyAssignment, key: string, context: EvaluationContext): RecordEntry | undefined {
    const value = context.evaluate(unwrapExpression(property.getInitializerOrThrow()), context);
    if (value === undefined) {
        return undefined;
    }
    const setsPrototype = key === '__proto__' && !TypeScriptMorphNode.isComputedPropertyName(property.getNameNode());
    return setsPrototype ? { kind: 'prototype', value } : { kind: 'data', key, value };
}

function namedEntry(property: NamedProperty, context: EvaluationContext): RecordEntry | undefined {
    const key = evaluatePropertyKey(property.getNameNode(), context);
    if (key === undefined) {
        return undefined;
    }
    if (TypeScriptMorphNode.isPropertyAssignment(property)) {
        return assignedEntry(property, key, context);
    }
    const value = createClosureValue(property, context.locals, undefined, context.allocation);
    if (TypeScriptMorphNode.isMethodDeclaration(property)) {
        return { kind: 'data', key, value };
    }
    return { kind: TypeScriptMorphNode.isGetAccessorDeclaration(property) ? 'getter' : 'setter', key, value };
}

function recordEntry(property: ObjectLiteralElementLike, context: EvaluationContext): RecordEntry | undefined {
    if (!context.consume()) {
        return undefined;
    }
    if (TypeScriptMorphNode.isShorthandPropertyAssignment(property)) {
        return shorthandEntry(property, context);
    }
    if (TypeScriptMorphNode.isSpreadAssignment(property)) {
        const value = context.evaluate(unwrapExpression(property.getExpression()), context);
        return value === undefined ? undefined : { kind: 'spread', value };
    }
    return namedEntry(property, context);
}

function valuePrototype(value: AbstractValue): ObjectPrototype | 'invalid' {
    if (isRecordResult(value)) {
        return value.value;
    }
    if (!isPrimitiveResult(value)) {
        return 'invalid';
    }
    return value.value === null ? null : 'object';
}

export function evaluateRecordLayout(
    object: ObjectLiteralExpression,
    context: EvaluationContext
): RecordLayout | undefined {
    let prototype: ObjectPrototype | 'invalid' = 'object';
    const members = Array.of<MemberEntry>();
    for (const property of object.getProperties()) {
        const entry = recordEntry(property, context);
        if (entry === undefined) {
            return undefined;
        }
        if (entry.kind === 'prototype') {
            prototype = valuePrototype(entry.value);
        } else {
            members.push(entry);
        }
    }
    return { prototype, members };
}
