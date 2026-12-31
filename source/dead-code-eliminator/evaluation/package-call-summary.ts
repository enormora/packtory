import { zip } from 'remeda';
import type { AbstractValue, Allocation, Closure, ClosureFunction } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { createIdentityNumbering, fingerprintInputs, type InputFingerprint } from './input-fingerprint.ts';
import { symbolsCreatedIn } from './intrinsic-call.ts';
import {
    createJournalRecording
} from './journal-recording.ts';
import {
    checksHold,
    clonedOperation,
    dependencyChecks,
    replayStepOf,
    type DependencyCheck,
    type ReplayStep
} from './journal-replay.ts';
import { isPackageSource } from './package-export.ts';
import { createValueCloning } from './value-cloning.ts';
import type { DependencySources, JournalOperation } from './journal-operation.ts';

export type PackageCall = {
    readonly closure: Closure;
    readonly thisValue: AbstractValue | undefined;
    readonly values: readonly AbstractValue[];
};

type Invoke = (context: EvaluationContext) => AbstractValue | undefined;

type CallSummary = {
    readonly allocation: Allocation;
    readonly inputs: InputFingerprint['identities'];
    readonly checks: readonly DependencyCheck[];
    readonly steps: readonly ReplayStep[];
    readonly result: AbstractValue | undefined;
    readonly depth: number;
};

type RecordedCall = { readonly value: AbstractValue | undefined; readonly summary: CallSummary | undefined; };

type SummaryNode = {
    readonly summaryAt: (context: EvaluationContext) => CallSummary | undefined;
    readonly record: (summarize: () => RecordedCall) => AbstractValue | undefined;
    readonly isRecording: () => boolean;
};

type CallInputs = {
    readonly node: SummaryNode;
    readonly fingerprint: InputFingerprint;
    readonly summaries: DeclarationSummaries;
};

const maximumSummaries = 4;
const maximumInputShapes = 32;

function dependencySources(context: EvaluationContext): DependencySources {
    return { journal: context.journal, trust: context.trustsPackageState, readConstant: context.readConstant };
}

function appliesAt(summary: CallSummary, context: EvaluationContext): boolean {
    const isReachable = summary.result !== undefined || context.depth >= summary.depth;
    return isReachable && checksHold(summary.checks, dependencySources(context));
}

function createSummaryNode(): SummaryNode {
    const summaries: CallSummary[] = [];
    let recording = false;
    return {
        summaryAt(context) {
            return summaries.find(function (summary) {
                return appliesAt(summary, context);
            });
        },
        record(summarize) {
            recording = true;
            const { value, summary } = summarize();
            recording = false;
            if (summary !== undefined && summaries.length < maximumSummaries) {
                summaries.push(summary);
            }
            return value;
        },
        isRecording() {
            return recording;
        }
    };
}

type DeclarationSummaries = {
    readonly fingerprint: (call: PackageCall, context: EvaluationContext) => InputFingerprint | undefined;
    readonly node: (key: string) => SummaryNode | undefined;
};

function inputValues(call: PackageCall): readonly (AbstractValue | undefined)[] {
    return [ { value: call.closure }, call.thisValue, ...call.values ];
}

function createDeclarationSummaries(): DeclarationSummaries {
    const number = createIdentityNumbering();
    const shapes = new Map<string, SummaryNode>();
    return {
        fingerprint(call, context) {
            return fingerprintInputs(inputValues(call), context.allocation, number);
        },
        node(key) {
            const known = shapes.get(key);
            if (known !== undefined || shapes.size >= maximumInputShapes) {
                return known;
            }
            const node = createSummaryNode();
            shapes.set(key, node);
            return node;
        }
    };
}

const declarationSummaries = new WeakMap<ClosureFunction, DeclarationSummaries>();

function summariesOf(closure: ClosureFunction): DeclarationSummaries {
    const summaries = declarationSummaries.get(closure) ?? createDeclarationSummaries();
    declarationSummaries.set(closure, summaries);
    return summaries;
}

function callInputs(call: PackageCall, context: EvaluationContext): CallInputs | undefined {
    const summaries = summariesOf(call.closure.closure);
    const fingerprint = summaries.fingerprint(call, context);
    if (fingerprint === undefined) {
        return undefined;
    }
    const node = summaries.node(`${context.interpretPackages}:${context.mayInterpretPackages}:${fingerprint.key}`);
    return node === undefined ? undefined : { node, fingerprint, summaries };
}

function instantiated(
    summary: CallSummary,
    inputs: InputFingerprint['identities'],
    context: EvaluationContext
): AbstractValue | undefined {
    const cloning = createValueCloning(summary.allocation, context.allocation, zip(summary.inputs, inputs));
    for (const step of summary.steps) {
        step(context.journal, cloning);
    }
    return summary.result === undefined ? undefined : cloning.value(summary.result);
}

type Recording = {
    readonly value: AbstractValue | undefined;
    readonly operations: readonly JournalOperation[];
    readonly isReusable: boolean;
};

function snapshot(
    recording: Recording,
    inputs: InputFingerprint['identities'],
    context: EvaluationContext
): CallSummary {
    const allocation = {};
    const cloning = createValueCloning(context.allocation, allocation, []);
    return {
        allocation,
        inputs: inputs.map(cloning.identity),
        checks: dependencyChecks(recording.operations),
        steps: recording.operations.map(function (operation) {
            return replayStepOf(clonedOperation(operation, cloning));
        }),
        result: recording.value === undefined ? undefined : cloning.value(recording.value),
        depth: context.depth
    };
}

function recordedCall(call: PackageCall, inputs: CallInputs, context: EvaluationContext, invoke: Invoke): Recording {
    const recording = createJournalRecording(dependencySources(context), context.allocation);
    const createdSymbols = symbolsCreatedIn(context.allocation);
    let exhausted = false;
    const value = invoke({
        ...context,
        journal: recording.journal,
        trustsPackageState: recording.trust,
        readConstant: recording.readConstant,
        consume() {
            const available = context.consume();
            exhausted = exhausted || !available;
            return available;
        }
    });
    const inputsAreUnchanged = inputs.summaries.fingerprint(call, context)?.key === inputs.fingerprint.key;
    const isReplayable = recording.isReplayable() && symbolsCreatedIn(context.allocation) === createdSymbols &&
        inputsAreUnchanged;
    const isSettled = value !== undefined || !exhausted;
    return { value, operations: recording.operations(), isReusable: isReplayable && isSettled };
}

function recordedValue(
    call: PackageCall,
    inputs: CallInputs,
    context: EvaluationContext,
    invoke: Invoke
): AbstractValue | undefined {
    return inputs.node.record(function () {
        const recording = recordedCall(call, inputs, context, invoke);
        const summary = recording.isReusable ? snapshot(recording, inputs.fingerprint.identities, context) : undefined;
        return { value: recording.value, summary };
    });
}

export function summarizedPackageCall(
    call: PackageCall,
    context: EvaluationContext,
    invoke: Invoke
): AbstractValue | undefined {
    const isEligible = context.journal.acceptsWrites && isPackageSource(call.closure.closure.getSourceFile());
    const inputs = isEligible ? callInputs(call, context) : undefined;
    if (inputs === undefined || inputs.node.isRecording()) {
        return invoke(context);
    }
    const summary = inputs.node.summaryAt(context);
    return summary === undefined
        ? recordedValue(call, inputs, context, invoke)
        : instantiated(summary, inputs.fingerprint.identities, context);
}
