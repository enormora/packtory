import {
    Node as TypeScriptMorphNode,
    type CallExpression,
    type Expression,
    type Identifier,
    type Node as TypeScriptMorphNodeType,
    type Statement
} from 'ts-morph';
import type {
    AbstractValue,
    EvaluationReference,
    LocalScope,
    ReadonlyEvaluationReference,
    WritableEvaluationReference
} from './abstract-value.ts';

export const maximumEvaluationDepth = 32;

export function createEvaluationBudget(maximumSteps: number): () => boolean {
    const steps = Array.prototype.keys.call({ length: maximumSteps });
    return function () {
        return Number.isSafeInteger(steps.next().value);
    };
}

export function readOnlyBinding(value: AbstractValue): ReadonlyEvaluationReference {
    return { value };
}

export function writableBinding(initial: AbstractValue): WritableEvaluationReference {
    let value = initial;
    return {
        get value() {
            return value;
        },
        assign(next) {
            value = next;
            return value;
        }
    };
}

export function createLocalScope(initial: ReadonlyMap<TypeScriptMorphNodeType, EvaluationReference>): LocalScope {
    const cells = new Map(initial);
    return {
        get(key) {
            return cells.get(key);
        },
        set(key, cell) {
            cells.set(key, cell);
            return cells;
        },
        fork() {
            return createLocalScope(cells);
        }
    };
}
type NormalCompletion = { readonly type: 'normal'; };
type LoopControlCompletion = { readonly type: 'break' | 'continue'; };
type ReturnCompletion = { readonly type: 'return'; readonly value: AbstractValue; };
export type Completion = LoopControlCompletion | NormalCompletion | ReturnCompletion;
export const normalCompletion: Completion = { type: 'normal' };
export type Invocation = {
    readonly callee: AbstractValue;
    readonly thisValue: AbstractValue | undefined;
    readonly values: readonly AbstractValue[];
    readonly site: TypeScriptMorphNodeType;
};

export type EvaluationContext = {
    readonly locals: LocalScope;
    readonly consume: () => boolean;
    readonly interpretPackages: boolean;
    readonly allocation: Readonly<Record<string, unknown>>;
    readonly thisValue: AbstractValue | undefined;
    readonly apply: (invocation: Invocation, context: EvaluationContext) => AbstractValue | undefined;
    readonly depth: number;
    readonly readConstant: (identifier: Identifier) => AbstractValue | undefined;
    readonly evaluate: (expression: TypeScriptMorphNodeType, context: EvaluationContext) => AbstractValue | undefined;
    readonly execute: (statement: Statement, context: EvaluationContext) => Completion | undefined;
    readonly call: (call: CallExpression, context: EvaluationContext) => AbstractValue | undefined;
};

export function declarationOf(node: TypeScriptMorphNodeType): TypeScriptMorphNodeType | undefined {
    const parent = node.getParent();
    const symbol = TypeScriptMorphNode.isShorthandPropertyAssignment(parent)
        ? parent.getValueSymbol()
        : node.getSymbol();
    const declarations = (symbol?.getDeclarations() ?? []).filter(function isBindingDeclaration(declaration) {
        return !TypeScriptMorphNode.isExpression(declaration);
    });
    return declarations.length === 1 ? declarations[0] : undefined;
}

export function bindingReference(expression: Expression, context: EvaluationContext): EvaluationReference | undefined {
    return TypeScriptMorphNode.isIdentifier(expression)
        ? context.locals.get(declarationOf(expression) ?? expression)
        : undefined;
}
