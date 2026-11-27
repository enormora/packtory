import { Node as TypeScriptMorphNode, type ParameterDeclaration } from 'ts-morph';
import { strictlyEqualResults, type AbstractValue } from './abstract-value.ts';
import { parameterBindingIsStable, runtimeParameters, type ExecutableFunction } from './call-target.ts';
import { writableBinding, type EvaluationContext } from './evaluation-context.ts';
import { evaluated } from './primitive-value.ts';

function parameterValue(
    parameter: ParameterDeclaration,
    received: AbstractValue,
    context: EvaluationContext
): AbstractValue | undefined {
    const initializer = parameter.getInitializer();
    if (initializer === undefined) {
        return received;
    }
    const usesDefault = strictlyEqualResults(received, evaluated(undefined));
    if (usesDefault !== true) {
        return usesDefault === false ? received : undefined;
    }
    return context.evaluate(initializer, context);
}

function bindParameter(parameter: ParameterDeclaration, received: AbstractValue, context: EvaluationContext): boolean {
    if (
        !TypeScriptMorphNode.isIdentifier(parameter.getNameNode()) || parameter.isRestParameter() ||
        !parameterBindingIsStable(parameter)
    ) {
        return false;
    }
    const value = parameterValue(parameter, received, context);
    if (value === undefined) {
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
