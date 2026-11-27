import { isDefined } from 'remeda';
import { Node as TypeScriptMorphNode, type NewExpression } from 'ts-morph';
import {
    distributedResult,
    isClassResult,
    isIntrinsicResult,
    nullishOf,
    opaqueResult,
    primitiveResult,
    isClosureResult,
    isPrimitiveResult,
    objectOfResult,
    typeOfResult,
    type AbstractValue,
    type AllocatedRecord,
    type ClassResult,
    type CollectionKind,
    type ClassValue,
    type InstanceField,
    type ObjectPrototype,
    type Closure,
    type ClosureResult
} from './abstract-value.ts';
import { evaluateFunctionInScope } from './function-scope-evaluation.ts';
import { collectionKinds } from './collection-kind.ts';
import { evaluateConstructionEffects } from './construction-evaluation.ts';
import { maximumEvaluationDepth, type EvaluationContext } from './evaluation-context.ts';
import { nonLocalConstructionIsEffectFree } from './intrinsic-construction.ts';
import { createCollectionRecord, createOrdinaryRecord, dataSlot, readProperty } from './object-model.ts';
import { evaluated } from './primitive-value.ts';

type Construction = {
    readonly target: AbstractValue;
    readonly values: readonly AbstractValue[];
    readonly site: NewExpression;
    readonly context: EvaluationContext;
};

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

type InstanceInitialization = (instance: AllocatedRecord) => AbstractValue | undefined;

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

type ConstructorValue = ClassResult | ClosureResult;

function constructWith(target: ConstructorValue, construction: Construction): AbstractValue | undefined {
    if (isClassResult(target)) {
        return constructInstance(construction, runClassConstructor(target.value, construction));
    }
    return isConstructibleFunction(target.value)
        ? constructInstance(construction, callConstructor(construction))
        : undefined;
}

function evaluatesConstructor(target: AbstractValue | undefined): target is ConstructorValue {
    return target !== undefined &&
        (isClosureResult(target) || isClassResult(target) && target.value.classNode.getExtends() === undefined);
}

function constructedValue(
    site: NewExpression,
    target: ConstructorValue,
    context: EvaluationContext
): AbstractValue | undefined {
    const values = site.getArguments().map(function (argument) {
        return TypeScriptMorphNode.isSpreadElement(argument) ? undefined : context.evaluate(argument, context);
    });
    return values.every(isDefined) ? constructWith(target, { target, values, site, context }) : undefined;
}

type RegularExpressionSource = { readonly pattern: string; readonly flags: string | undefined; };

const maximumRegularExpressionArguments = 2;

function textOf(value: AbstractValue | undefined): string | undefined {
    const primitive = primitiveResult(value);
    return primitive?.value === undefined ? undefined : String(primitive.value);
}

function regularExpressionSource(site: NewExpression, context: EvaluationContext): RegularExpressionSource | undefined {
    const texts = site.getArguments().map(function (argument) {
        return textOf(context.evaluate(argument, context));
    });
    const [ pattern, flags ] = texts;
    const complete = texts.length <= maximumRegularExpressionArguments && texts.every(isDefined);
    return complete && pattern !== undefined ? { pattern, flags } : undefined;
}

function sourceIsValid(source: RegularExpressionSource): boolean {
    const { pattern, flags } = source;
    let valid = true;
    try {
        Reflect.construct(RegExp, [ pattern, flags ]);
    } catch {
        valid = false;
    }
    return valid;
}

function regularExpressionValue(site: NewExpression, context: EvaluationContext): AbstractValue | undefined {
    const source = regularExpressionSource(site, context);
    return source !== undefined && sourceIsValid(source) ? opaqueResult('object') : undefined;
}

function declaredConstructionValue(expression: NewExpression, context: EvaluationContext): AbstractValue | undefined {
    const effectFree = evaluateConstructionEffects(expression, context) ||
        nonLocalConstructionIsEffectFree(expression, context);
    return effectFree ? { value: createOrdinaryRecord(context.allocation, 'unknown') } : undefined;
}

function emptyCollectionValue(kind: CollectionKind): IntrinsicConstruction {
    return function (site, context) {
        const empty = site.getArguments().every(function (argument) {
            const value = context.evaluate(argument, context);
            return value !== undefined && nullishOf(value) === true;
        });
        return empty
            ? { value: createCollectionRecord(context.allocation, kind) }
            : declaredConstructionValue(site, context);
    };
}

type IntrinsicConstruction = (site: NewExpression, context: EvaluationContext) => AbstractValue | undefined;

function intrinsicConstructions(): ReadonlyMap<string, IntrinsicConstruction> {
    return new Map([
        [ 'RegExp', regularExpressionValue ],
        ...collectionKinds().map(function (kind) {
            return [ kind, emptyCollectionValue(kind) ] as const;
        })
    ]);
}

export function constructionValue(expression: NewExpression, context: EvaluationContext): AbstractValue | undefined {
    if (context.depth >= maximumEvaluationDepth) {
        return undefined;
    }
    const local = { ...context, depth: context.depth + 1 };
    const target = local.evaluate(expression.getExpression(), local);
    const intrinsicConstruction = target !== undefined && isIntrinsicResult(target)
        ? intrinsicConstructions().get(target.value.intrinsic)
        : undefined;
    if (intrinsicConstruction !== undefined) {
        return intrinsicConstruction(expression, local);
    }
    return evaluatesConstructor(target)
        ? constructedValue(expression, target, local)
        : declaredConstructionValue(expression, context);
}
