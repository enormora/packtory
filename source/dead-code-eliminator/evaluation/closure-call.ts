import { Node as TypeScriptMorphNode } from 'ts-morph';
import { hasDynamicScope } from '../dynamic-scope.ts';
import type { AbstractValue, Closure } from './abstract-value.ts';
import { functionIsSynchronous, type ExecutableFunction } from './call-target.ts';
import type { EvaluationContext, Invocation } from './evaluation-context.ts';
import { evaluateFunctionInScope } from './function-scope-evaluation.ts';
import { summarizedPackageCall } from './package-call-summary.ts';
import { evaluated } from './primitive-value.ts';
import { sourceIsStrict } from './declaration-binding-stability.ts';

function closureIsCallable(closure: ExecutableFunction): boolean {
    return functionIsSynchronous(closure) && !hasDynamicScope(closure.getSourceFile());
}

function closureThis(closure: Closure, thisValue: AbstractValue | undefined): AbstractValue | undefined {
    if (TypeScriptMorphNode.isArrowFunction(closure.closure)) {
        return closure.lexicalThis;
    }
    const received = closure.bound === undefined ? thisValue : closure.bound.thisValue;
    return received ?? (sourceIsStrict(closure.closure.getSourceFile()) ? evaluated(undefined) : undefined);
}

export function evaluateClosureCall(
    closure: Closure,
    invocation: Invocation,
    context: EvaluationContext
): AbstractValue | undefined {
    if (!closureIsCallable(closure.closure)) {
        return undefined;
    }
    const call = {
        closure,
        thisValue: closureThis(closure, invocation.thisValue),
        values: [ ...closure.bound?.values ?? [], ...invocation.values ]
    };
    function invoke(callContext: EvaluationContext): AbstractValue | undefined {
        return evaluateFunctionInScope(closure.closure, call.values, callContext, {
            scope: closure.scope.fork(),
            thisValue: call.thisValue
        });
    }
    return summarizedPackageCall(call, context, invoke);
}
