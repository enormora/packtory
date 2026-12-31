import { Node as TypeScriptMorphNode, type CallExpression, type PropertyAccessExpression } from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { evaluated } from './primitive-value.ts';
import { distributedResult } from './value-distribution.ts';

type StringMethod = (receiver: string, argumentValues: readonly AbstractValue[]) => AbstractValue | undefined;

function textArgument(value: AbstractValue | undefined): string | undefined {
    return typeof value?.value === 'string' ? value.value : undefined;
}

function positionArgument(value: AbstractValue | undefined, fallback: number): number | undefined {
    if (value?.value === undefined) {
        return fallback;
    }
    return typeof value.value === 'number' ? value.value : undefined;
}

function searchMethod(
    defaultPosition: (receiver: string) => number,
    search: (receiver: string, text: string, position: number) => boolean | number
): StringMethod {
    return function (receiver, [ text, position ]) {
        const searched = textArgument(text);
        const from = positionArgument(position, defaultPosition(receiver));
        return searched === undefined || from === undefined ? undefined : evaluated(search(receiver, searched, from));
    };
}

function sliceMethod(receiver: string, [ start, end ]: readonly AbstractValue[]): AbstractValue | undefined {
    const from = positionArgument(start, 0);
    const to = positionArgument(end, receiver.length);
    return from === undefined || to === undefined ? undefined : evaluated(receiver.slice(from, to));
}

function startPosition(): number {
    return 0;
}

function endPosition(receiver: string): number {
    return receiver.length;
}

function stringMethods(): ReadonlyMap<string, StringMethod> {
    return new Map([
        [
            'indexOf',
            searchMethod(startPosition, function (receiver: string, text: string, position: number) {
                return receiver.indexOf(text, position);
            })
        ],
        [
            'includes',
            searchMethod(startPosition, function (receiver: string, text: string, position: number) {
                return receiver.includes(text, position);
            })
        ],
        [
            'startsWith',
            searchMethod(startPosition, function (receiver: string, text: string, position: number) {
                return receiver.startsWith(text, position);
            })
        ],
        [
            'endsWith',
            searchMethod(endPosition, function (receiver: string, text: string, position: number) {
                return receiver.endsWith(text, position);
            })
        ],
        [ 'slice', sliceMethod ]
    ]);
}

function stringReceiverValue(
    access: PropertyAccessExpression,
    context: EvaluationContext,
    read: (receiver: string) => AbstractValue | undefined
): AbstractValue | undefined {
    const receiver = context.evaluate(access.getExpression(), context);
    return receiver === undefined ? undefined : distributedResult(receiver, function (alternative) {
        return typeof alternative.value === 'string' ? read(alternative.value) : undefined;
    });
}

export function evaluateStringMethodCall(
    call: CallExpression,
    argumentValues: readonly AbstractValue[],
    context: EvaluationContext
): AbstractValue | undefined {
    const callee = unwrapExpression(call.getExpression());
    if (!TypeScriptMorphNode.isPropertyAccessExpression(callee)) {
        return undefined;
    }
    const method = stringMethods().get(callee.getName());
    if (method === undefined) {
        return undefined;
    }
    const intact = intrinsicIntegrityOf(call.getSourceFile()).isIntact([ 'String', 'prototype', callee.getName() ]);
    return intact
        ? stringReceiverValue(callee, context, function (receiver) {
            return method(receiver, argumentValues);
        })
        : undefined;
}

export function evaluateStringLength(
    access: PropertyAccessExpression,
    context: EvaluationContext
): AbstractValue | undefined {
    return access.getName() === 'length'
        ? stringReceiverValue(access, context, function (receiver) {
            return evaluated(receiver.length);
        })
        : undefined;
}
