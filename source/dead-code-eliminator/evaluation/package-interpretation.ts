import type { Expression } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { createEvaluationBudget, type EvaluationContext } from './evaluation-context.ts';
import { readsPackageImport } from './package-import-value.ts';

const packageInterpretationSteps = 100_000;

export function packageInterpretationValue(
    node: Expression,
    context: EvaluationContext,
    evaluate: (node: Expression, context: EvaluationContext) => AbstractValue | undefined
): AbstractValue | undefined {
    if (context.interpretPackages || !context.mayInterpretPackages || !readsPackageImport(node)) {
        return undefined;
    }
    return evaluate(node, {
        ...context,
        interpretPackages: true,
        consume: createEvaluationBudget(packageInterpretationSteps)
    });
}
