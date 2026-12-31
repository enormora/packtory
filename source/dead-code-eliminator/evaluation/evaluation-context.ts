import type {
    Node as TypeScriptMorphNode,
    CallExpression,
    Identifier,
    Node as TypeScriptMorphNodeType,
    Statement
} from 'ts-morph';
import type { StateJournal } from './state-journal.ts';
import type { AbstractValue, Allocation, LocalScope } from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';
import type { Completion } from './completion.ts';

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

export function argumentAt(invocation: Invocation, index: number): AbstractValue {
    return invocation.values[index] ?? evaluated(undefined);
}
