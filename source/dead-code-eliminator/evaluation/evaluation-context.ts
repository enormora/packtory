import {
    Node as TypeScriptMorphNode,
    type CallExpression,
    type Expression,
    type Identifier,
    type Node as TypeScriptMorphNodeType,
    type Statement
} from 'ts-morph';
import { bindingValueIsStable } from '../binding-stability.ts';
import type { StateJournal } from './state-journal.ts';
import {
    opaqueResult,
    type AbstractValue,
    type Allocation,
    type BindingCell,
    type EvaluationReference,
    type LocalScope,
    type ReadonlyBindingCell,
    type WritableBindingCell
} from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';

export type PropertyAccess = {
    readonly key: string;
    readonly receiver: AbstractValue;
    readonly site: TypeScriptMorphNode;
    readonly context: EvaluationContext;
};

export const maximumEvaluationDepth = 32;

export function createEvaluationBudget(maximumSteps: number): () => boolean {
    const steps = Array.prototype.keys.call({ length: maximumSteps });
    return function () {
        return Number.isSafeInteger(steps.next().value);
    };
}

export function readOnlyBinding(value: AbstractValue, allocation: Allocation): ReadonlyBindingCell {
    return { allocation, writable: false, value };
}

export function writableBinding(initial: AbstractValue, allocation: Allocation): WritableBindingCell {
    let value = initial;
    return {
        allocation,
        writable: true,
        get value() {
            return value;
        },
        assign(next) {
            value = next;
            return value;
        }
    };
}

const cellDeclarations = new WeakMap<BindingCell, TypeScriptMorphNodeType>();

export function declarationOfCell(cell: BindingCell): TypeScriptMorphNodeType | undefined {
    return cellDeclarations.get(cell);
}

export function createLocalScope(initial: ReadonlyMap<TypeScriptMorphNodeType, BindingCell>): LocalScope {
    const cells = new Map(initial);
    return {
        get(key) {
            return cells.get(key);
        },
        set(key, cell) {
            cellDeclarations.set(cell, key);
            cells.set(key, cell);
            return cells;
        },
        fork() {
            return createLocalScope(cells);
        },
        bindings() {
            return Array.from(cells);
        }
    };
}

type NormalCompletion = { readonly type: 'normal'; };
type LoopControlCompletion = { readonly type: 'break' | 'continue'; };
type ReturnCompletion = { readonly type: 'return'; readonly value: AbstractValue; };
export type Completion = LoopControlCompletion | NormalCompletion | ReturnCompletion;

export const normalCompletion: Completion = { type: 'normal' };

export function completeIteration(completion: Completion | undefined): Completion | undefined {
    return completion?.type === 'continue' ? normalCompletion : completion;
}

export function completeLoop(completion: Completion | undefined): Completion | undefined {
    return completion?.type === 'break' ? normalCompletion : completion;
}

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
    readonly mayInterpretPackages: boolean;
    readonly allocation: Allocation;
    readonly journal: StateJournal;
    readonly trustsPackageState: (allocation: Allocation) => boolean;
    readonly thisValue: AbstractValue | undefined;
    readonly apply: (invocation: Invocation, context: EvaluationContext) => AbstractValue | undefined;
    readonly depth: number;
    readonly readConstant: (identifier: Identifier) => AbstractValue | undefined;
    readonly evaluate: (expression: TypeScriptMorphNodeType, context: EvaluationContext) => AbstractValue | undefined;
    readonly execute: (statement: Statement, context: EvaluationContext) => Completion | undefined;
    readonly call: (call: CallExpression, context: EvaluationContext) => AbstractValue | undefined;
};

export function trustsAllocation(allocation: Allocation, context: EvaluationContext): boolean {
    return context.trustsPackageState(allocation);
}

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

const stableBindings = new WeakMap<TypeScriptMorphNodeType, { readonly stable: boolean; }>();

function declaredName(declaration: TypeScriptMorphNodeType): TypeScriptMorphNodeType | undefined {
    return TypeScriptMorphNode.isBindingNamed(declaration) || TypeScriptMorphNode.isFunctionDeclaration(declaration)
        ? declaration.getNameNode()
        : undefined;
}

function capturedBindingIsStable(declaration: TypeScriptMorphNodeType): boolean {
    const name = declaredName(declaration);
    const known = stableBindings.get(declaration) ?? {
        stable: TypeScriptMorphNode.isIdentifier(name) && bindingValueIsStable(name)
    };
    stableBindings.set(declaration, known);
    return known.stable;
}

function capturedReference(cell: BindingCell, declaration: TypeScriptMorphNodeType): EvaluationReference {
    const stable = !cell.writable || capturedBindingIsStable(declaration);
    return { value: stable ? cell.value : opaqueResult('value') };
}

export function bindingReference(expression: Expression, context: EvaluationContext): EvaluationReference | undefined {
    const declaration = declarationOf(expression) ?? expression;
    const cell = context.locals.get(declaration);
    if (cell === undefined || cell.allocation === context.allocation) {
        return cell;
    }
    return trustsAllocation(cell.allocation, context)
        ? context.journal.cell(cell)
        : capturedReference(cell, declaration);
}

export function argumentAt(invocation: Invocation, index: number): AbstractValue {
    return invocation.values[index] ?? evaluated(undefined);
}
