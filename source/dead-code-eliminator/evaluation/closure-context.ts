import type { CallExpression } from 'ts-morph';
import type { Closure } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';

export function closureContext(
    closure: Closure,
    call: CallExpression,
    context: EvaluationContext
): EvaluationContext {
    const source = closure.closure.getSourceFile();
    if (source === call.getSourceFile()) {
        return context;
    }
    const module = evaluationEnvironmentOf(source).packageModule(source);
    return { ...context, readConstant: module.readConstant, call: module.call };
}
