import { isPrimitiveResult, accessorSlot, dataSlot, type AbstractValue, type PropertySlot } from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import { typeOfResult } from './value-outcome.ts';

export type DescriptorField = 'configurable' | 'enumerable' | 'get' | 'set' | 'value' | 'writable';

export type DescriptorFields = ReadonlyMap<DescriptorField, AbstractValue>;

type Attributes = { readonly enumerable: boolean; readonly configurable: boolean; };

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

export function redefinedSlot(fields: DescriptorFields, existing: PropertySlot | undefined): PropertySlot | undefined {
    if (existing === undefined) {
        return definedSlot(fields, absentSlot());
    }
    return existing.configurable ? definedSlot(fields, existing) : undefined;
}
