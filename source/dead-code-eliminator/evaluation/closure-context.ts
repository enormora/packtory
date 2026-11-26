import type { CallExpression } from 'ts-morph';
import { builderCallIsPure } from '../liveness/builder-return.ts';
import { opaqueResult, type AbstractValue, type Closure } from './abstract-value.ts';
import { isPackageSource } from './package-export.ts';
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

export function annotatedPackageClosureValue(closure: Closure): AbstractValue | undefined {
    const declaration = closure.closure;
    return isPackageSource(declaration.getSourceFile()) && builderCallIsPure(declaration)
        ? opaqueResult('value')
        : undefined;
}
