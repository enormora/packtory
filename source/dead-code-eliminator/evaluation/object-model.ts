import type { Node as TypeScriptMorphNode } from 'ts-morph';
import {
    isIntrinsicResult,
    objectOfResult,
    type AbstractValue,
    type EvaluationReference
} from './abstract-value.ts';
import type { EvaluationContext, PropertyAccess } from './evaluation-context.ts';
import { intrinsicMemberValue } from './intrinsic-value.ts';
import { readChain } from './property-read.ts';
import { writeRecordProperty } from './property-write.ts';

export function propertyReference(
    receiver: AbstractValue,
    key: string,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): EvaluationReference | undefined {
    if (isIntrinsicResult(receiver)) {
        const member = intrinsicMemberValue(receiver.value.intrinsic, receiver.value.kind, key, site);
        return member === undefined ? undefined : { value: member };
    }
    const object = objectOfResult(receiver);
    if (object === undefined) {
        return undefined;
    }
    const access: PropertyAccess = { key, receiver, site, context };
    const value = readChain(object, access);
    return value === undefined ? undefined : {
        value,
        assign(next) {
            return writeRecordProperty(object, next, access) ? next : undefined;
        }
    };
}

export function readProperty(
    receiver: AbstractValue,
    key: string,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): AbstractValue | undefined {
    return propertyReference(receiver, key, site, context)?.value;
}
