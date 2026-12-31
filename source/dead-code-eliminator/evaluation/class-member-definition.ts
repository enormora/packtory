import {
    Node as TypeScriptMorphNode,
    type ClassElement,
    type GetAccessorDeclaration,
    type MethodDeclaration,
    type SetAccessorDeclaration,
    type PropertyDeclaration
} from 'ts-morph';
import {
    accessorSlot,
    dataSlot,
    type AbstractValue,
    type AllocatedRecord,
    type PropertySlot
} from './abstract-value.ts';
import { createClosureValue } from './function-object.ts';
import { evaluated } from './primitive-value.ts';
import { evaluatePropertyKey } from './property-key-evaluation.ts';
import type { ClassBody } from './class-object.ts';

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

export function defineMethod(member: ClassElement, body: ClassBody): boolean {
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

export function initializeStaticMember(member: ClassElement, body: ClassBody): boolean {
    if (TypeScriptMorphNode.isClassStaticBlockDeclaration(member)) {
        const block = member.getBody();
        return TypeScriptMorphNode.isBlock(block) && body.context.execute(block, body.context)?.type === 'normal';
    }
    if (!TypeScriptMorphNode.isPropertyDeclaration(member)) {
        return true;
    }
    return member.isStatic() ? defineStaticField(member, body) : declareInstanceField(member, body);
}
