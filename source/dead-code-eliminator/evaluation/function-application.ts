import type { CallExpression } from 'ts-morph';
import { applyIntrinsicCallee, receivedCallee } from './closure-context.ts';
import { isClosureResult, type AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { nonLocalCallValue } from './opaque-call.ts';
import { evaluateClosureCall } from './closure-call.ts';
import { distributedResult } from './value-distribution.ts';
import { annotatedPackageClosureValue } from './annotated-package-closure.ts';

export const applyFunction: EvaluationContext['apply'] = function (invocation, context) {
    return distributedResult(invocation.callee, function (alternative) {
        if (!isClosureResult(alternative)) {
            return applyIntrinsicCallee(alternative, invocation, context);
        }
        return evaluateClosureCall(alternative.value, invocation, context) ??
            annotatedPackageClosureValue(alternative.value);
    });
};

export function calleeValueCall(
    call: CallExpression,
    values: readonly AbstractValue[],
    context: EvaluationContext
): AbstractValue | undefined {
    const target = receivedCallee(call.getExpression(), context);
    const closureValue = target === undefined
        ? undefined
        : applyFunction({ callee: target.callee, thisValue: target.thisValue, values, site: call }, context);
    return closureValue ?? nonLocalCallValue(call, values, context);
}
