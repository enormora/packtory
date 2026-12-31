import type { EvaluationContext } from '../dead-code-eliminator/evaluation/evaluation-context.ts';
import { evaluateExpression } from '../dead-code-eliminator/evaluation/expression-evaluation.ts';
import { evaluateStatement } from '../dead-code-eliminator/evaluation/statement-evaluation.ts';
import { createStateJournal } from '../dead-code-eliminator/evaluation/journal-creation.ts';
import { createLocalScope } from '../dead-code-eliminator/evaluation/local-scope.ts';

export function createBoundedEvaluationContext(depth: number, fuel: number): EvaluationContext {
    let remaining = fuel;
    return {
        depth,
        interpretPackages: false,
        mayInterpretPackages: true,
        allocation: {},
        journal: createStateJournal(),
        trustsPackageState() {
            return false;
        },
        thisValue: undefined,
        apply() {
            return undefined;
        },
        locals: createLocalScope(new Map()),
        consume() {
            remaining -= 1;
            return remaining >= 0;
        },
        readConstant() {
            return undefined;
        },
        evaluate: evaluateExpression,
        execute: evaluateStatement,
        call() {
            return undefined;
        }
    };
}
