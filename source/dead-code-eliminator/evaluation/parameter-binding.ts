import type { ParameterDeclaration } from 'ts-morph';
import { identifierOf } from '../binding-name.ts';
import type { AbstractValue } from './abstract-value.ts';
import { parameterBindingIsStable, runtimeParameters, type ExecutableFunction } from './call-target.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { createArrayRecord } from './allocated-record.ts';
import { evaluated } from './primitive-value.ts';
import { strictlyEqualResults } from './value-equality.ts';
import { writableBinding } from './local-scope.ts';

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
    if (identifierOf(parameter.getNameNode()) === undefined || !parameterBindingIsStable(parameter)) {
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
        const received = parameter.isRestParameter()
            ? { value: createArrayRecord(context.allocation, values.slice(index)) }
            : values[index] ?? evaluated(undefined);
        return bindParameter(parameter, received, context);
    });
}
