import type { Node as TypeScriptMorphNode, SourceFile } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { createCallEvaluator } from './callee-evaluation.ts';
import type { KnownConstants } from './constant-binding.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { changesAreUnobservable } from './unobservable-change.ts';
import { createEvaluationContext } from './initial-evaluation-context.ts';
import { constantValueFor } from './constant-availability.ts';

export type BoundedEvaluator = (expression: TypeScriptMorphNode) => AbstractValue | undefined;
type PackageStateTrustFor = (expression: TypeScriptMorphNode) => EvaluationContext['trustsPackageState'];

function createTrustingEvaluator(
    sourceFile: SourceFile,
    values: KnownConstants,
    trustFor: PackageStateTrustFor,
    mayInterpretPackages: boolean
): BoundedEvaluator {
    const evaluateCallSite = createCallEvaluator(sourceFile);
    return function (expression) {
        const context = {
            ...createEvaluationContext(evaluateCallSite(), function (identifier) {
                return constantValueFor(identifier, values, expression);
            }),
            trustsPackageState: trustFor(expression),
            mayInterpretPackages
        };
        const value = context.evaluate(expression, context);
        return changesAreUnobservable(context.journal, context.allocation) ? value : undefined;
    };
}

export function createBoundedEvaluator(sourceFile: SourceFile, values: KnownConstants): BoundedEvaluator {
    return createTrustingEvaluator(sourceFile, values, evaluationEnvironmentOf(sourceFile).packageStateTrust, true);
}

export function createBundleBoundedEvaluator(sourceFile: SourceFile, values: KnownConstants): BoundedEvaluator {
    return createTrustingEvaluator(sourceFile, values, evaluationEnvironmentOf(sourceFile).packageStateTrust, false);
}

export function createOptimisticBoundedEvaluator(sourceFile: SourceFile, values: KnownConstants): BoundedEvaluator {
    const trust = evaluationEnvironmentOf(sourceFile).optimisticPackageStateTrust;
    return createTrustingEvaluator(sourceFile, values, function () {
        return trust;
    }, true);
}
