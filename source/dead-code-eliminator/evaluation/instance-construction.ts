import { isDefined } from 'remeda';
import { Node as TypeScriptMorphNode, type NewExpression } from 'ts-morph';
import {
    isClassResult,
    isPrimitiveResult,
    objectOfResult,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type ClassValue,
    type InstanceField,
    type ObjectPrototype,
    type Closure,
    type ClassResult,
    type ClosureResult
} from './abstract-value.ts';
import { evaluateFunctionInScope } from './function-scope-evaluation.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { readProperty } from './object-model.ts';
import { evaluated } from './primitive-value.ts';
import { distributedResult } from './value-distribution.ts';
import { typeOfResult } from './value-outcome.ts';
import { createOrdinaryRecord } from './allocated-record.ts';

type Construction = {
    readonly target: AbstractValue;
    readonly values: readonly AbstractValue[];
    readonly site: NewExpression;
    readonly context: EvaluationContext;
};

type InstanceInitialization = (instance: AllocatedRecord) => AbstractValue | undefined;

export type ConstructorValue = ClassResult | ClosureResult;

function returnsObject(value: AbstractValue): boolean | undefined {
    if (isPrimitiveResult(value)) {
        return false;
    }
    const type = typeOfResult(value);
    return type === undefined ? undefined : type === 'object' || type === 'function';
}

function constructedResult(instance: AllocatedRecord, returned: AbstractValue): AbstractValue | undefined {
    return distributedResult(returned, function (alternative) {
        const objectReturned = returnsObject(alternative);
        if (objectReturned === undefined) {
            return undefined;
        }
        return objectReturned ? alternative : { value: instance };
    });
}

function instancePrototype(prototype: AbstractValue): ObjectPrototype {
    if (isPrimitiveResult(prototype)) {
        return 'object';
    }
    return objectOfResult(prototype) ?? 'unknown';
}

function instanceFor(construction: Construction): AllocatedRecord | undefined {
    const prototype = readProperty(construction.target, 'prototype', construction.site, construction.context);
    return prototype === undefined
        ? undefined
        : createOrdinaryRecord(construction.context.allocation, instancePrototype(prototype));
}

function isConstructibleFunction(closure: Closure): boolean {
    const target = closure.closure;
    const isDeclaredFunction = TypeScriptMorphNode.isFunctionDeclaration(target) ||
        TypeScriptMorphNode.isFunctionExpression(target);
    return isDeclaredFunction && closure.bound === undefined;
}

function constructInstance(construction: Construction, initialize: InstanceInitialization): AbstractValue | undefined {
    const instance = instanceFor(construction);
    if (instance === undefined) {
        return undefined;
    }
    const returned = initialize(instance);
    return returned === undefined ? undefined : constructedResult(instance, returned);
}

function callConstructor(construction: Construction): InstanceInitialization {
    return function (instance) {
        return construction.context.apply({
            callee: construction.target,
            thisValue: { value: instance },
            values: construction.values,
            site: construction.site
        }, construction.context);
    };
}

function initializeField(field: InstanceField, instance: AllocatedRecord, context: EvaluationContext): boolean {
    const value = field.initializer === undefined
        ? evaluated(undefined)
        : context.evaluate(field.initializer, context);
    return value !== undefined && instance.defineSlot(field.key, dataSlot(value));
}

function runClassConstructor(classValue: ClassValue, construction: Construction): InstanceInitialization {
    return function (instance) {
        const node = classValue.classNode;
        const thisValue = { value: instance };
        const context = { ...construction.context, locals: classValue.scope.fork(), thisValue };
        const initialized = classValue.instanceFields.every(function (field) {
            return initializeField(field, instance, context);
        });
        const [ declaredConstructor ] = node.getConstructors();
        if (!initialized || declaredConstructor === undefined) {
            return initialized ? evaluated(undefined) : undefined;
        }
        return evaluateFunctionInScope(declaredConstructor, construction.values, context, {
            scope: context.locals,
            thisValue
        });
    };
}

function constructWith(target: ConstructorValue, construction: Construction): AbstractValue | undefined {
    if (isClassResult(target)) {
        return constructInstance(construction, runClassConstructor(target.value, construction));
    }
    return isConstructibleFunction(target.value)
        ? constructInstance(construction, callConstructor(construction))
        : undefined;
}

export function constructedValue(
    site: NewExpression,
    target: ConstructorValue,
    context: EvaluationContext
): AbstractValue | undefined {
    const values = site.getArguments().map(function (argument) {
        return TypeScriptMorphNode.isSpreadElement(argument) ? undefined : context.evaluate(argument, context);
    });
    return values.every(isDefined) ? constructWith(target, { target, values, site, context }) : undefined;
}
