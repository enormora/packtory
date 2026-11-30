import type { Node as TypeScriptMorphNode, SourceFile } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { createCallEvaluator } from './callee-evaluation.ts';
import { constantValueFor, type KnownConstants } from './constant-binding.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { changesAreUnobservable } from './guarded-fill.ts';
import { createEvaluationContext } from './local-call.ts';

export type BoundedEvaluator = (expression: TypeScriptMorphNode) => AbstractValue | undefined;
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
        return changesAreUnobservable(context.journal, context.allocation) ? value : undefined;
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
