import { constant } from 'remeda';
import type { Node as TypeScriptMorphNode, SourceFile } from 'ts-morph';
import {
    createLocalScope,
    createEvaluationBudget,
    type EvaluationContext
} from './evaluation-context.ts';
import { evaluateExpression } from './expression-evaluation.ts';
import { evaluateStatement } from './statement-evaluation.ts';
import { constantValueFor, type KnownConstants } from './constant-binding.ts';
import type { AbstractValue } from './abstract-value.ts';
import { applyFunction, createCallEvaluator } from './callee-evaluation.ts';
import { createStateJournal } from './state-journal.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';

const maximumEvaluationSteps = 2048;

export function createEvaluationContext(
    call: EvaluationContext['call'],
    readConstant: EvaluationContext['readConstant']
): EvaluationContext {
    return {
        locals: createLocalScope(new Map()),
        depth: 0,
        readConstant,
        consume: createEvaluationBudget(maximumEvaluationSteps),
        interpretPackages: false,
        allocation: {},
        journal: createStateJournal(),
        trustsPackageState: constant(false),
        thisValue: undefined,
        apply: applyFunction,
        evaluate: evaluateExpression,
        execute: evaluateStatement,
        call
    };
}

type BoundedEvaluator = (expression: TypeScriptMorphNode) => AbstractValue | undefined;
type PackageStateTrustFor = (expression: TypeScriptMorphNode) => EvaluationContext['trustsPackageState'];

function createTrustingEvaluator(
    sourceFile: SourceFile,
    values: KnownConstants,
    trustFor: PackageStateTrustFor
): BoundedEvaluator {
    const evaluateCallSite = createCallEvaluator(sourceFile);
    return function (expression) {
        const context = {
            ...createEvaluationContext(evaluateCallSite(), function (identifier) {
                return constantValueFor(identifier, values, expression);
            }),
            trustsPackageState: trustFor(expression)
        };
        const value = context.evaluate(expression, context);
        return context.journal.isRestored() ? value : undefined;
    };
}

export function createBoundedEvaluator(sourceFile: SourceFile, values: KnownConstants): BoundedEvaluator {
    return createTrustingEvaluator(sourceFile, values, evaluationEnvironmentOf(sourceFile).packageStateTrust);
}

export function createOptimisticBoundedEvaluator(sourceFile: SourceFile, values: KnownConstants): BoundedEvaluator {
    const trust = evaluationEnvironmentOf(sourceFile).optimisticPackageStateTrust;
    return createTrustingEvaluator(sourceFile, values, function () {
        return trust;
    });
}
