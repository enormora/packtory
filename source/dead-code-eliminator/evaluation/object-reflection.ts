import { constant } from 'remeda';
import { match } from 'ts-pattern';
import type { Node as TypeScriptMorphNode } from 'ts-morph';
import {
    isPrimitiveResult,
    objectOfResult,
    typeOfResult,
    type AbstractValue,
    type AllocatedRecord,
    type PropertySlot
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { intrinsicNamedValue } from './intrinsic-value.ts';
import {
    accessorSlot,
    createOrdinaryRecord,
    dataSlot,
    prototypeChain,
    propertyPresence,
    terminalPrototypeOf,
    readProperty,
    slotStore,
    type SlotStore
} from './object-model.ts';
import { evaluated } from './primitive-value.ts';

type DescriptorField = 'configurable' | 'enumerable' | 'get' | 'set' | 'value' | 'writable';

type DescriptorFields = ReadonlyMap<DescriptorField, AbstractValue>;

type PropertyAccess = { readonly site: TypeScriptMorphNode; readonly context: EvaluationContext; };

export type PropertyDefinition = {
    readonly target: AbstractValue;
    readonly key: string;
    readonly descriptor: AbstractValue;
};

type Attributes = { readonly enumerable: boolean; readonly configurable: boolean; };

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

function descriptorFields(descriptor: AbstractValue, access: PropertyAccess): DescriptorFields | undefined {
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

function booleanField(fields: DescriptorFields, name: DescriptorField, fallback: boolean): boolean | undefined {
    const value = fields.get(name);
    if (value === undefined) {
        return fallback;
    }
    return isPrimitiveResult(value) ? Boolean(value.value) : undefined;
}

function accessorField(
    fields: DescriptorFields,
    name: 'get' | 'set',
    fallback: AbstractValue | undefined
): AbstractValue | 'invalid' | undefined {
    const value = fields.get(name);
    if (value === undefined) {
        return fallback;
    }
    const type = typeOfResult(value);
    if (type === 'undefined') {
        return undefined;
    }
    return type === 'function' ? value : 'invalid';
}

function definedAttributes(fields: DescriptorFields, existing: PropertySlot): Attributes | undefined {
    const enumerable = booleanField(fields, 'enumerable', existing.enumerable);
    const configurable = booleanField(fields, 'configurable', existing.configurable);
    return enumerable === undefined || configurable === undefined ? undefined : { enumerable, configurable };
}

function accessorDefinition(
    fields: DescriptorFields,
    existing: PropertySlot,
    attributes: Attributes
): PropertySlot | undefined {
    const getter = accessorField(fields, 'get', existing.getter);
    const setter = accessorField(fields, 'set', existing.setter);
    const invalid = getter === 'invalid' || setter === 'invalid' || fields.has('value') || fields.has('writable');
    return invalid ? undefined : { ...accessorSlot(getter, setter), ...attributes };
}

function dataDefinition(
    fields: DescriptorFields,
    existing: PropertySlot,
    attributes: Attributes
): PropertySlot | undefined {
    const writable = booleanField(fields, 'writable', existing.writable);
    const value = fields.get('value') ?? existing.value ?? evaluated(undefined);
    return writable === undefined ? undefined : { ...dataSlot(value), writable, ...attributes };
}

function definedSlot(fields: DescriptorFields, existing: PropertySlot): PropertySlot | undefined {
    const attributes = definedAttributes(fields, existing);
    if (attributes === undefined) {
        return undefined;
    }
    const accessor = fields.has('get') || fields.has('set');
    return accessor ? accessorDefinition(fields, existing, attributes) : dataDefinition(fields, existing, attributes);
}

function absentSlot(): PropertySlot {
    return { ...dataSlot(evaluated(undefined)), writable: false, enumerable: false, configurable: false };
}

function redefinedSlot(fields: DescriptorFields, existing: PropertySlot | undefined): PropertySlot | undefined {
    if (existing === undefined) {
        return definedSlot(fields, absentSlot());
    }
    return existing.configurable ? definedSlot(fields, existing) : undefined;
}

function storeOf(target: AbstractValue, context: EvaluationContext): SlotStore | undefined {
    const object = objectOfResult(target);
    return object === undefined ? undefined : slotStore(object, context);
}

export function defineOwnProperty(
    definition: PropertyDefinition,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): boolean {
    const store = storeOf(definition.target, context);
    const fields = descriptorFields(definition.descriptor, { site, context });
    if (store === undefined || fields === undefined) {
        return false;
    }
    const slot = redefinedSlot(fields, store.ownSlot(definition.key));
    return slot !== undefined && store.defineSlot(definition.key, slot);
}

function prototypeValue(record: AllocatedRecord, site: TypeScriptMorphNode): AbstractValue | undefined {
    const [ next ] = prototypeChain(record.prototype);
    if (next !== undefined) {
        return { value: next };
    }
    return match(terminalPrototypeOf(record.prototype))
        .with(null, function () {
            return evaluated(null);
        })
        .with('object', function () {
            return intrinsicNamedValue('Object.prototype', site);
        })
        .with('array', function () {
            return intrinsicNamedValue('Array.prototype', site);
        })
        .with('function', function () {
            return intrinsicNamedValue('Function.prototype', site);
        })
        .otherwise(constant(undefined));
}

export function prototypeOf(
    target: AbstractValue,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): AbstractValue | undefined {
    const object = objectOfResult(target);
    return object === undefined || slotStore(object, context) === undefined
        ? undefined
        : prototypeValue(object, site);
}

export function ownSlotPresence(target: AbstractValue, key: string, context: EvaluationContext): boolean | undefined {
    const store = storeOf(target, context);
    return store === undefined ? undefined : store.ownSlot(key) !== undefined;
}

function descriptorRecord(slot: PropertySlot, context: EvaluationContext): AbstractValue {
    const descriptor = createOrdinaryRecord(context.allocation, 'object');
    const fields: readonly (readonly [string, AbstractValue])[] = slot.kind === 'data'
        ? [ [ 'value', slot.value ], [ 'writable', evaluated(slot.writable) ] ]
        : [ [ 'get', slot.getter ?? evaluated(undefined) ], [ 'set', slot.setter ?? evaluated(undefined) ] ];
    const attributes = [
        [ 'enumerable', evaluated(slot.enumerable) ],
        [ 'configurable', evaluated(slot.configurable) ]
    ] as const;
    for (const [ name, value ] of [ ...fields, ...attributes ]) {
        descriptor.defineSlot(name, dataSlot(value));
    }
    return { value: descriptor };
}

export function ownPropertyDescriptor(
    target: AbstractValue,
    key: string,
    context: EvaluationContext
): AbstractValue | undefined {
    const store = storeOf(target, context);
    if (store === undefined) {
        return undefined;
    }
    const slot = store.ownSlot(key);
    return slot === undefined ? evaluated(undefined) : descriptorRecord(slot, context);
}
