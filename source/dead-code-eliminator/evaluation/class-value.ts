import { takeWhile } from 'remeda';
import {
    Node as TypeScriptMorphNode,
    type ClassElement,
    type ClassExpression,
    type GetAccessorDeclaration,
    type MethodDeclaration,
    type SetAccessorDeclaration,
    type Node as TypeScriptMorphNodeType,
    type PropertyDeclaration
} from 'ts-morph';
import { hasClassImpurity } from '../class-purity.ts';
import {
    isClassResult,
    isClosureResult,
    isIntrinsicResult,
    isPrimitiveResult,
    objectOfResult,
    opaqueResult,
    accessorSlot,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type ClassNode,
    type ClassResult,
    type InstanceField,
    type ObjectPrototype,
    type PropertySlot
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { createClosureValue } from './function-object.ts';
import { readProperty } from './object-model.ts';
import { evaluated } from './primitive-value.ts';
import { evaluateComputedKey, evaluatePropertyKey } from './property-key-evaluation.ts';
import { createOrdinaryRecord } from './allocated-record.ts';

type ClassParent = { readonly value: AbstractValue | undefined; readonly prototype: ObjectPrototype; };

type ClassBody = {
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

function classParent(node: ClassNode, context: EvaluationContext): ClassParent | undefined {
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

function createClassObject(node: ClassNode, parent: ClassParent, context: EvaluationContext): ClassBody {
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

type ClassMethod = GetAccessorDeclaration | MethodDeclaration | SetAccessorDeclaration;

function targetOf(member: ClassMethod, body: ClassBody): AllocatedRecord {
    return member.isStatic() ? body.value.value.object : body.prototype;
}

function defineOwnProperty(target: AllocatedRecord, key: string, slot: PropertySlot): boolean {
    return target.ownSlot(key)?.configurable !== false && target.defineSlot(key, slot);
}

function isClassMethod(member: ClassElement): member is ClassMethod {
    return TypeScriptMorphNode.isMethodDeclaration(member) || TypeScriptMorphNode.isGetAccessorDeclaration(member) ||
        TypeScriptMorphNode.isSetAccessorDeclaration(member);
}

function memberKey(member: ClassMethod | PropertyDeclaration, body: ClassBody): string | undefined {
    const name = member.getNameNode();
    const decorated = member.getDecorators().length > 0;
    return decorated || TypeScriptMorphNode.isPrivateIdentifier(name)
        ? undefined
        : evaluatePropertyKey(name, body.context);
}

function methodSlot(member: ClassMethod, closure: AbstractValue, existing: PropertySlot | undefined): PropertySlot {
    if (TypeScriptMorphNode.isMethodDeclaration(member)) {
        return { ...dataSlot(closure), enumerable: false };
    }
    const getter = TypeScriptMorphNode.isGetAccessorDeclaration(member) ? closure : existing?.getter;
    const setter = TypeScriptMorphNode.isSetAccessorDeclaration(member) ? closure : existing?.setter;
    return { ...accessorSlot(getter, setter), enumerable: false };
}

function defineMethod(member: ClassElement, body: ClassBody): boolean {
    if (!isClassMethod(member)) {
        return true;
    }
    const key = memberKey(member, body);
    if (key === undefined) {
        return false;
    }
    const target = targetOf(member, body);
    const closure = createClosureValue(member, body.context.locals, undefined, body.context.allocation);
    return defineOwnProperty(target, key, methodSlot(member, closure, target.ownSlot(key)));
}

function defineStaticField(member: PropertyDeclaration, body: ClassBody): boolean {
    const key = memberKey(member, body);
    const initializer = member.getInitializer();
    const value = initializer === undefined ? evaluated(undefined) : body.context.evaluate(initializer, body.context);
    return key !== undefined && value !== undefined && defineOwnProperty(body.value.value.object, key, dataSlot(value));
}

function declareInstanceField(member: PropertyDeclaration, body: ClassBody): boolean {
    const key = memberKey(member, body);
    if (key === undefined) {
        return false;
    }
    body.declareField({ key, initializer: member.getInitializer() });
    return true;
}

function initializeStaticMember(member: ClassElement, body: ClassBody): boolean {
    if (TypeScriptMorphNode.isClassStaticBlockDeclaration(member)) {
        const block = member.getBody();
        return TypeScriptMorphNode.isBlock(block) && body.context.execute(block, body.context)?.type === 'normal';
    }
    if (!TypeScriptMorphNode.isPropertyDeclaration(member)) {
        return true;
    }
    return member.isStatic() ? defineStaticField(member, body) : declareInstanceField(member, body);
}

export function evaluateClassValue(node: ClassNode, context: EvaluationContext): ClassResult | undefined {
    const parent = node.getDecorators().length === 0 ? classParent(node, context) : undefined;
    if (parent === undefined) {
        return undefined;
    }
    const body = createClassObject(node, parent, context);
    const members = node.getMembers();
    const defined = members.every(function (member) {
        return defineMethod(member, body);
    }) && members.every(function (member) {
        return initializeStaticMember(member, body);
    });
    return defined ? body.value : undefined;
}

function classExpressionShape(expression: ClassExpression, context: EvaluationContext): AbstractValue | undefined {
    const impure = hasClassImpurity(
        expression,
        function (candidate) {
            return context.evaluate(candidate, context) !== undefined;
        },
        function (key) {
            return evaluateComputedKey(key, context);
        }
    );
    return impure ? undefined : opaqueResult('value');
}

export function classExpressionValue(
    expression: ClassExpression,
    context: EvaluationContext
): AbstractValue | undefined {
    return evaluateClassValue(expression, context) ?? classExpressionShape(expression, context);
}
