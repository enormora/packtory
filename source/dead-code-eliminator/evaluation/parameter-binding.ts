import { Node as TypeScriptMorphNode, type ParameterDeclaration } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { parameterBindingIsStable, runtimeParameters, type ExecutableFunction } from './call-target.ts';
import { writableBinding, type EvaluationContext } from './evaluation-context.ts';
import { evaluated } from './primitive-value.ts';

function bindParameter(parameter: ParameterDeclaration, value: AbstractValue, context: EvaluationContext): boolean {
    if (
        !TypeScriptMorphNode.isIdentifier(parameter.getNameNode()) || parameter.isRestParameter() ||
        parameter.getInitializer() !== undefined || !parameterBindingIsStable(parameter)
    ) {
        return false;
    }
    context.locals.set(parameter, writableBinding(value, context.allocation));
    return true;
}

export function bindParameters(
    target: ExecutableFunction,
    values: readonly AbstractValue[],
    context: EvaluationContext
): boolean {
    return runtimeParameters(target).every(function (parameter, index) {
        return bindParameter(parameter, values[index] ?? evaluated(undefined), context);
    });
}
