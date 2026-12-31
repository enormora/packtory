import { takeWhile } from 'remeda';
import type { Node as TypeScriptMorphNodeType } from 'ts-morph';
import {
    isClassResult,
    isClosureResult,
    isIntrinsicResult,
    isPrimitiveResult,
    objectOfResult,
    opaqueResult,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type ClassNode,
    type ClassResult,
    type InstanceField,
    type ObjectPrototype
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { readProperty } from './object-model.ts';
import { evaluated } from './primitive-value.ts';
import { createOrdinaryRecord } from './allocated-record.ts';

type ClassParent = { readonly value: AbstractValue | undefined; readonly prototype: ObjectPrototype; };

export type ClassBody = {
    readonly value: ClassResult;
    readonly prototype: AllocatedRecord;
    readonly context: EvaluationContext;
    readonly declareField: (field: InstanceField) => void;
};

function builtInParentPrototype(parent: AbstractValue): ObjectPrototype | undefined {
    if (isPrimitiveResult(parent)) {
        return parent.value === null ? null : undefined;
    }
    if (!isIntrinsicResult(parent)) {
        return undefined;
    }
    return parent.value.intrinsic === 'Object' ? 'object' : 'unknown';
}

function parentPrototype(
    parent: AbstractValue,
    site: TypeScriptMorphNodeType,
    context: EvaluationContext
): ObjectPrototype | undefined {
    if (!isClosureResult(parent) && !isClassResult(parent)) {
        return builtInParentPrototype(parent);
    }
    const prototype = readProperty(parent, 'prototype', site, context);
    return prototype === undefined ? undefined : objectOfResult(prototype);
}

export function classParent(node: ClassNode, context: EvaluationContext): ClassParent | undefined {
    const heritage = node.getExtends()?.getExpression();
    if (heritage === undefined) {
        return { value: undefined, prototype: 'object' };
    }
    const value = context.evaluate(heritage, context);
    if (value === undefined) {
        return undefined;
    }
    const prototype = parentPrototype(value, heritage, context);
    return prototype === undefined ? undefined : { value, prototype };
}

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

function defineClassSlots(node: ClassNode, value: ClassResult, prototype: AllocatedRecord): void {
    const { object } = value.value;
    const hidden = { enumerable: false, writable: false };
    object.defineSlot('length', { ...dataSlot(constructorLength(node)), ...hidden });
    object.defineSlot('name', { ...dataSlot(className(node)), ...hidden });
    object.defineSlot('prototype', { ...dataSlot({ value: prototype }), ...hidden, configurable: false });
    prototype.defineSlot('constructor', { ...dataSlot(value), enumerable: false });
}

export function createClassObject(node: ClassNode, parent: ClassParent, context: EvaluationContext): ClassBody {
    const parentObject = parent.value === undefined ? undefined : objectOfResult(parent.value);
    const object = createOrdinaryRecord(context.allocation, parentObject ?? 'function');
    const prototype = createOrdinaryRecord(context.allocation, parent.prototype);
    const instanceFields = Array.of<InstanceField>();
    const value: ClassResult = {
        value: { classNode: node, scope: context.locals, parent: parent.value, object, instanceFields }
    };
    defineClassSlots(node, value, prototype);
    return {
        value,
        prototype,
        context: { ...context, thisValue: value },
        declareField(field) {
            instanceFields.push(field);
        }
    };
}
