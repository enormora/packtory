import { takeWhile } from 'remeda';
import {
    opaqueResult,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type ClassNode,
    type ClassResult
} from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';

function constructorLength(node: ClassNode): AbstractValue {
    const [ declaredConstructor ] = node.getConstructors();
    const parameters = declaredConstructor?.getParameters() ?? [];
    return evaluated(
        takeWhile(parameters, function isCountedParameter(parameter) {
            return parameter.getInitializer() === undefined && !parameter.isRestParameter();
        })
            .length
    );
}

function className(node: ClassNode): AbstractValue {
    const name = node.getName();
    return name === undefined ? opaqueResult('primitive') : evaluated(name);
}

export function defineClassSlots(node: ClassNode, value: ClassResult, prototype: AllocatedRecord): void {
    const { object } = value.value;
    const hidden = { enumerable: false, writable: false };
    object.defineSlot('length', { ...dataSlot(constructorLength(node)), ...hidden });
    object.defineSlot('name', { ...dataSlot(className(node)), ...hidden });
    object.defineSlot('prototype', { ...dataSlot({ value: prototype }), ...hidden, configurable: false });
    prototype.defineSlot('constructor', { ...dataSlot(value), enumerable: false });
}
