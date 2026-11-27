import type { BinaryExpression, Expression, Statement } from 'ts-morph';
import { eitherResult, shortCircuitSelection, type AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluateCallWithoutLocalTargets } from './opaque-call.ts';
import { expressionIsWriteFree } from './write-free-expression.ts';
import { createReadOnlyJournal } from './state-journal.ts';

export function speculativeContext(
    node: Expression | Statement,
    context: EvaluationContext
): EvaluationContext | undefined {
    return expressionIsWriteFree(node)
        ? {
            ...context,
            locals: context.locals.fork(),
            call: evaluateCallWithoutLocalTargets,
            allocation: {},
            journal: createReadOnlyJournal(context.journal)
        }
        : undefined;
}

export function speculativeValue(expression: Expression, context: EvaluationContext): AbstractValue | undefined {
    const speculative = speculativeContext(expression, context);
    return speculative?.evaluate(expression, speculative);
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
