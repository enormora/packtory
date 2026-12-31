import type {
    CallExpression,
    SourceFile
} from 'ts-morph';
import { isDefined } from 'remeda';
import {
    callsLocalBinding,
    shortCircuitsOptionalCall
} from './closure-context.ts';
import {
    createCallTargetResolver,
    functionIsSynchronous,
    type CallTargetResolver
} from './call-target.ts';
import {
    maximumEvaluationDepth,
    type EvaluationContext
} from './evaluation-context.ts';
import { evaluated } from './primitive-value.ts';
import { annotatedCallValue } from './opaque-call.ts';
import { distributedArguments } from './value-distribution.ts';
import { createCalleeEvaluation, type CalleeEvaluation } from './function-call-evaluation.ts';
import { calleeValueCall } from './function-application.ts';

function evaluateCall(
    call: CallExpression,
    context: EvaluationContext,
    resolveTarget: CallTargetResolver,
    evaluateResult: CalleeEvaluation
): ReturnType<EvaluationContext['call']> {
    if (context.depth >= maximumEvaluationDepth) {
        return undefined;
    }
    if (shortCircuitsOptionalCall(call, context)) {
        return evaluated(undefined);
    }
    const values = call.getArguments().map(function (argument) {
        return context.evaluate(argument, context);
    });
    if (!values.every(isDefined)) {
        return undefined;
    }
    const target = callsLocalBinding(call, context) ? undefined : resolveTarget(call);
    return distributedArguments(values, function (argumentValues) {
        return target === undefined
            ? calleeValueCall(call, argumentValues, context)
            : evaluateResult(target, argumentValues, context) ?? annotatedCallValue(call);
    });
}

export function createCallEvaluator(sourceFile: SourceFile): () => EvaluationContext['call'] {
    const resolveTarget = createCallTargetResolver(sourceFile, functionIsSynchronous);
    return function () {
        const evaluateResult = createCalleeEvaluation();
        return function (call, context) {
            return evaluateCall(call, context, resolveTarget, evaluateResult);
        };
    };
}
