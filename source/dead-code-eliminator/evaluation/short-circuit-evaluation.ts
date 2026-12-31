import type { BinaryExpression, Expression, ConditionalExpression } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluateCallWithoutLocalTargets } from './opaque-call.ts';
import { createReadOnlyJournal } from './state-journal.ts';
import { eitherResult } from './value-distribution.ts';
import { shortCircuitSelection, truthinessOf } from './value-outcome.ts';

export function speculativeContext(context: EvaluationContext): EvaluationContext {
    return {
        ...context,
        locals: context.locals.fork(),
        call: evaluateCallWithoutLocalTargets,
        allocation: {},
        journal: createReadOnlyJournal(context.journal)
    };
}

function speculativeValue(expression: Expression, context: EvaluationContext): AbstractValue | undefined {
    const speculative = speculativeContext(context);
    return speculative.evaluate(expression, speculative);
}

function speculativeRightValue(
    expression: BinaryExpression,
    left: AbstractValue,
    context: EvaluationContext
): AbstractValue | undefined {
    const value = speculativeValue(expression.getRight(), context);
    return value === undefined ? undefined : eitherResult(left, value);
}

export function evaluateLogicalOperands(
    expression: BinaryExpression,
    left: AbstractValue,
    context: EvaluationContext
): AbstractValue | 'not-logical' | undefined {
    const selection = shortCircuitSelection(expression.getOperatorToken().getKind(), left);
    if (selection === undefined) {
        return 'not-logical';
    }
    if (selection === 'left') {
        return left;
    }
    return selection === 'right'
        ? context.evaluate(expression.getRight(), context)
        : speculativeRightValue(expression, left, context);
}

function eitherBranchValue(expression: ConditionalExpression, context: EvaluationContext): AbstractValue | undefined {
    const whenTrue = speculativeValue(expression.getWhenTrue(), context);
    const whenFalse = speculativeValue(expression.getWhenFalse(), context);
    return whenTrue === undefined || whenFalse === undefined ? undefined : eitherResult(whenTrue, whenFalse);
}

export function evaluateConditional(
    expression: ConditionalExpression,
    context: EvaluationContext
): AbstractValue | undefined {
    const condition = context.evaluate(expression.getCondition(), context);
    if (condition === undefined) {
        return undefined;
    }
    const truthy = truthinessOf(condition);
    if (truthy === undefined) {
        return eitherBranchValue(expression, context);
    }
    return context.evaluate(truthy ? expression.getWhenTrue() : expression.getWhenFalse(), context);
}
