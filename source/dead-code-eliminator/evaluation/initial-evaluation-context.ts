import { constant } from 'remeda';
import { createEvaluationBudget, type EvaluationContext } from './evaluation-context.ts';
import { evaluateExpression } from './expression-evaluation.ts';
import { evaluateStatement } from './statement-evaluation.ts';
import { applyFunction } from './function-application.ts';
import { createStateJournal } from './journal-creation.ts';
import { createLocalScope } from './local-scope.ts';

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
        mayInterpretPackages: true,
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
