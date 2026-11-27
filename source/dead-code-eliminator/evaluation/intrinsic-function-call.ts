import { isPrimitiveResult, objectOfResult, primitiveResult, type AbstractValue } from './abstract-value.ts';
import { collectionFunctions, type IntrinsicFunction } from './collection-method-call.ts';
import type { EvaluationContext, Invocation } from './evaluation-context.ts';
import {
    defineOwnProperty,
    ownPropertyDescriptor,
    ownSlotPresence,
    prototypeOf
} from './object-reflection.ts';
import { arrayLengthOf, dataSlot, slotStore } from './object-model.ts';
import { propertyKeyOf } from './property-key-evaluation.ts';
import { evaluated } from './primitive-value.ts';

const registeredSymbols = new Map<string, symbol>();

function argumentAt(invocation: Invocation, index: number): AbstractValue {
    return invocation.values[index] ?? evaluated(undefined);
}

function registeredSymbol(invocation: Invocation): AbstractValue | undefined {
    const key = argumentAt(invocation, 0);
    if (!isPrimitiveResult(key)) {
        return undefined;
    }
    const name = String(key.value);
    const symbol = registeredSymbols.get(name) ?? Symbol(name);
    registeredSymbols.set(name, symbol);
    return { value: symbol };
}

function definedProperty(invocation: Invocation, context: EvaluationContext): AbstractValue | undefined {
    const [ target = evaluated(undefined), keyValue = evaluated(undefined), descriptor = evaluated(undefined) ] =
        invocation.values;
    const key = propertyKeyOf(keyValue);
    const defined = key !== undefined && defineOwnProperty({ target, key, descriptor }, invocation.site, context);
    return defined ? target : undefined;
}

function ownDescriptor(invocation: Invocation, context: EvaluationContext): AbstractValue | undefined {
    const key = propertyKeyOf(argumentAt(invocation, 1));
    return key === undefined ? undefined : ownPropertyDescriptor(argumentAt(invocation, 0), key, context);
}

function ownPropertyPresence(
    target: AbstractValue,
    keyValue: AbstractValue,
    context: EvaluationContext
): AbstractValue | undefined {
    const key = propertyKeyOf(keyValue);
    const present = key === undefined ? undefined : ownSlotPresence(target, key, context);
    return present === undefined ? undefined : evaluated(present);
}

function calledFunction(invocation: Invocation, context: EvaluationContext): AbstractValue | undefined {
    const callee = invocation.thisValue ?? evaluated(undefined);
    return context.apply({
        callee,
        thisValue: argumentAt(invocation, 0),
        values: invocation.values.slice(1),
        site: invocation.site
    }, context);
}

function bigIntSyntaxIsValid(text: string): boolean {
    let valid = true;
    try {
        BigInt(text);
    } catch {
        valid = false;
    }
    return valid;
}

function bigIntValue(invocation: Invocation): AbstractValue | undefined {
    const input = primitiveResult(argumentAt(invocation, 0));
    return input !== undefined && bigIntSyntaxIsValid(String(input.value))
        ? evaluated(BigInt(String(input.value)))
        : undefined;
}

function pushedLength(invocation: Invocation, context: EvaluationContext): AbstractValue | undefined {
    const array = objectOfResult(invocation.thisValue ?? evaluated(undefined));
    const store = array?.prototype === 'array' ? slotStore(array, context) : undefined;
    const pushed = store !== undefined && invocation.values.every(function (value) {
        return store.defineSlot(String(arrayLengthOf(store)), dataSlot(value));
    });
    return pushed ? evaluated(arrayLengthOf(store)) : undefined;
}

function intrinsicFunctions(): ReadonlyMap<string, IntrinsicFunction> {
    return new Map<string, IntrinsicFunction>([
        [ 'Symbol.for', registeredSymbol ],
        [ 'Object.defineProperty', definedProperty ],
        [ 'Object.getOwnPropertyDescriptor', ownDescriptor ],
        [
            'Object.getPrototypeOf',
            function (invocation, context) {
                return prototypeOf(argumentAt(invocation, 0), invocation.site, context);
            }
        ],
        [
            'Object.hasOwn',
            function (invocation, context) {
                return ownPropertyPresence(argumentAt(invocation, 0), argumentAt(invocation, 1), context);
            }
        ],
        [
            'Object.prototype.hasOwnProperty',
            function (invocation, context) {
                return ownPropertyPresence(
                    invocation.thisValue ?? evaluated(undefined),
                    argumentAt(invocation, 0),
                    context
                );
            }
        ],
        [ 'Function.prototype.call', calledFunction ],
        [ 'BigInt', bigIntValue ],
        [ 'Array.prototype.push', pushedLength ],
        ...collectionFunctions()
    ]);
}

export function applyIntrinsicFunction(
    path: string,
    invocation: Invocation,
    context: EvaluationContext
): AbstractValue | undefined {
    return intrinsicFunctions().get(path)?.(invocation, context);
}
