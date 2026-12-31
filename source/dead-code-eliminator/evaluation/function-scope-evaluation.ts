import { Node as TypeScriptMorphNode } from 'ts-morph';
import type { AbstractValue, LocalScope } from './abstract-value.ts';
import type { ExecutableFunction } from './call-target.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { initializeHoistedLocals } from './hoisted-locals.ts';
import { bindParameters } from './parameter-binding.ts';
import { evaluated } from './primitive-value.ts';
import type { Completion } from './completion.ts';

export type CallFrame = { readonly scope: LocalScope; readonly thisValue: AbstractValue | undefined; };

function completionValue(completion: Completion | undefined): AbstractValue | undefined {
    if (completion === undefined) {
        return undefined;
    }
    if (completion.type === 'return') {
        return completion.value;
    }
    return completion.type === 'normal' ? evaluated(undefined) : undefined;
}

export function evaluateFunctionBody(
    target: ExecutableFunction,
    context: EvaluationContext
): AbstractValue | undefined {
    if (!initializeHoistedLocals(target, context)) {
        return undefined;
    }
    const body = target.getBody();
    if (!TypeScriptMorphNode.isBlock(body)) {
        return TypeScriptMorphNode.isExpression(body) ? context.evaluate(body, context) : undefined;
    }
    return completionValue(context.execute(body, context));
}

export function evaluateFunctionInScope(
    target: ExecutableFunction,
    values: readonly AbstractValue[],
    context: EvaluationContext,
    frame: CallFrame
): AbstractValue | undefined {
    const local = { ...context, locals: frame.scope, depth: context.depth + 1, thisValue: frame.thisValue };
    return bindParameters(target, values, local)
        ? evaluateFunctionBody(target, local)
        : undefined;
}
