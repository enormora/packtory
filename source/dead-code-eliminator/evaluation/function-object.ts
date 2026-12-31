import { Node as TypeScriptMorphNode } from 'ts-morph';
import { takeWhile } from 'remeda';
import {
    opaqueResult,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type Allocation,
    type Closure,
    type ClosureFunction,
    type FunctionBinding,
    type ClosureResult,
    type LocalScope
} from './abstract-value.ts';
import { runtimeParameters } from './call-target.ts';
import { createOrdinaryRecord } from './allocated-record.ts';
import { evaluated } from './primitive-value.ts';

function functionName(closure: ClosureFunction): AbstractValue {
    const name = TypeScriptMorphNode.isFunctionDeclaration(closure) || TypeScriptMorphNode.isFunctionExpression(closure)
        ? closure.getName()
        : undefined;
    return name === undefined ? opaqueResult('primitive') : evaluated(name);
}

function functionLength(closure: ClosureFunction): AbstractValue {
    const counted = takeWhile(runtimeParameters(closure), function isCountedParameter(parameter) {
        return parameter.getInitializer() === undefined && !parameter.isRestParameter();
    });
    return evaluated(counted.length);
}

function ownPrototype(
    closure: ClosureFunction,
    value: ClosureResult,
    allocation: Allocation
): AbstractValue | undefined {
    if (!TypeScriptMorphNode.isFunctionDeclaration(closure) && !TypeScriptMorphNode.isFunctionExpression(closure)) {
        return undefined;
    }
    if (closure.isGenerator()) {
        return opaqueResult('object');
    }
    if (closure.isAsync()) {
        return undefined;
    }
    const prototype = createOrdinaryRecord(allocation, 'object');
    prototype.defineSlot('constructor', { ...dataSlot(value), enumerable: false });
    return { value: prototype };
}

function defineFunctionSlots(object: AllocatedRecord, value: ClosureResult, allocation: Allocation): void {
    const { closure } = value.value;
    const hidden = { enumerable: false, writable: false };
    object.defineSlot('length', { ...dataSlot(functionLength(closure)), ...hidden });
    object.defineSlot('name', { ...dataSlot(functionName(closure)), ...hidden });
    const prototype = ownPrototype(closure, value, allocation);
    if (prototype !== undefined) {
        object.defineSlot('prototype', { ...dataSlot(prototype), enumerable: false, configurable: false });
    }
}

export function createClosureValue(
    closure: ClosureFunction,
    scope: LocalScope,
    lexicalThis: AbstractValue | undefined,
    allocation: Allocation
): ClosureResult {
    const object = createOrdinaryRecord(allocation, 'function');
    const value: ClosureResult = { value: { closure, scope, lexicalThis, object, bound: undefined } };
    defineFunctionSlots(object, value, allocation);
    return value;
}

export type BoundFunctionSlots = { readonly name: AbstractValue; readonly length: AbstractValue; };

function combinedBinding(target: Closure, binding: FunctionBinding): FunctionBinding {
    return target.bound === undefined
        ? binding
        : { thisValue: target.bound.thisValue, values: [ ...target.bound.values, ...binding.values ] };
}

export function createBoundClosureValue(
    target: Closure,
    binding: FunctionBinding,
    slots: BoundFunctionSlots,
    allocation: Allocation
): ClosureResult {
    const object = createOrdinaryRecord(allocation, 'function');
    const hidden = { enumerable: false, writable: false };
    object.defineSlot('length', { ...dataSlot(slots.length), ...hidden });
    object.defineSlot('name', { ...dataSlot(slots.name), ...hidden });
    return { value: { ...target, object, bound: combinedBinding(target, binding) } };
}
