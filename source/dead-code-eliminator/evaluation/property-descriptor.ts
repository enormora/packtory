import type { Node as TypeScriptMorphNode } from 'ts-morph';
import { objectOfResult, type AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { readProperty } from './object-model.ts';
import { slotStore } from './slot-store.ts';
import { prototypeChain, terminalPrototypeOf } from './prototype-chain.ts';
import { propertyPresence } from './property-presence.ts';
import type { DescriptorField, DescriptorFields } from './redefined-slot.ts';

type PropertyAccess = { readonly site: TypeScriptMorphNode; readonly context: EvaluationContext; };

function chainIsKnown(descriptor: AbstractValue, context: EvaluationContext): boolean {
    const object = objectOfResult(descriptor);
    if (object === undefined) {
        return false;
    }
    const terminal = terminalPrototypeOf(object);
    return (terminal === 'object' || terminal === null) && prototypeChain(object).every(function (record) {
        return slotStore(record, context) !== undefined;
    });
}

function descriptorField(
    descriptor: AbstractValue,
    name: DescriptorField,
    access: PropertyAccess
): AbstractValue | 'absent' | undefined {
    return propertyPresence(descriptor, name, access.site, access.context) === true
        ? readProperty(descriptor, name, access.site, access.context)
        : 'absent';
}

export function descriptorFields(descriptor: AbstractValue, access: PropertyAccess): DescriptorFields | undefined {
    if (!chainIsKnown(descriptor, access.context)) {
        return undefined;
    }
    const names: readonly DescriptorField[] = [ 'configurable', 'enumerable', 'get', 'set', 'value', 'writable' ];
    const fields = new Map<DescriptorField, AbstractValue>();
    const complete = names.every(function (name) {
        const value = descriptorField(descriptor, name, access);
        if (value === undefined) {
            return false;
        }
        if (value !== 'absent') {
            fields.set(name, value);
        }
        return true;
    });
    return complete ? fields : undefined;
}
