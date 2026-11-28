import { objectOfResult, typeOfResult, type AbstractValue } from './abstract-value.ts';
import type { IntrinsicFunction } from './collection-method-call.ts';
import type { EvaluationContext, Invocation } from './evaluation-context.ts';
import {
    arrayLengthOf,
    createArrayRecord,
    dataSlot,
    propertyPresence,
    readProperty,
    slotStore,
    type SlotStore
} from './object-model.ts';
import { evaluated } from './primitive-value.ts';

function receiverArrayStore(invocation: Invocation, context: EvaluationContext): SlotStore | undefined {
    const record = objectOfResult(invocation.thisValue ?? evaluated(undefined));
    return record?.prototype === 'array' ? slotStore(record, context) : undefined;
}

function pushedLength(invocation: Invocation, context: EvaluationContext): AbstractValue | undefined {
    const store = receiverArrayStore(invocation, context);
    const pushed = store !== undefined && invocation.values.every(function (value) {
        return store.defineSlot(String(arrayLengthOf(store)), dataSlot(value));
    });
    return pushed ? evaluated(arrayLengthOf(store)) : undefined;
}

function arrayLength(array: AbstractValue, context: EvaluationContext): number | undefined {
    const record = objectOfResult(array);
    const store = record === undefined ? undefined : slotStore(record, context);
    const length = store === undefined ? undefined : arrayLengthOf(store);
    return record?.prototype === 'array' ? length : undefined;
}

type MapCall = {
    readonly array: AbstractValue;
    readonly callback: AbstractValue;
    readonly thisArgument: AbstractValue;
    readonly site: Invocation['site'];
};

type MappedElement = AbstractValue | 'hole' | undefined;

function mappedValue(call: MapCall, index: number, context: EvaluationContext): AbstractValue | undefined {
    const element = readProperty(call.array, String(index), call.site, context);
    return element === undefined ? undefined : context.apply({
        callee: call.callback,
        thisValue: call.thisArgument,
        values: [ element, evaluated(index), call.array ],
        site: call.site
    }, context);
}

function mappedElement(call: MapCall, index: number, context: EvaluationContext): MappedElement {
    const present = propertyPresence(call.array, String(index), call.site, context);
    if (present !== true) {
        return present === false ? 'hole' : undefined;
    }
    return mappedValue(call, index, context);
}

function mapCall(invocation: Invocation, array: AbstractValue): MapCall | undefined {
    const [ callback = evaluated(undefined), thisArgument = evaluated(undefined) ] = invocation.values;
    return typeOfResult(callback) === 'function' ? { array, callback, thisArgument, site: invocation.site } : undefined;
}

function mappedArray(invocation: Invocation, context: EvaluationContext): AbstractValue | undefined {
    const array = invocation.thisValue ?? evaluated(undefined);
    const length = arrayLength(array, context);
    const call = mapCall(invocation, array);
    if (length === undefined || call === undefined) {
        return undefined;
    }
    const elements = Array.from({ length }, function (_unused, index) {
        return mappedElement(call, index, context);
    });
    const complete = elements.every(function (element) {
        return element !== undefined;
    });
    return complete ? { value: createArrayRecord(context.allocation, elements) } : undefined;
}

export function arrayFunctions(): readonly (readonly [string, IntrinsicFunction])[] {
    return [
        [ 'Array.prototype.push', pushedLength ],
        [ 'Array.prototype.map', mappedArray ]
    ];
}
