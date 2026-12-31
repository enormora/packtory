import { isClosureResult, isPrimitiveResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { argumentAt, type EvaluationContext, type Invocation } from './evaluation-context.ts';
import { createBoundClosureValue } from './function-object.ts';
import { readProperty } from './object-model.ts';
import { evaluated } from './primitive-value.ts';

function boundName(name: AbstractValue): AbstractValue {
    if (!isPrimitiveResult(name)) {
        return opaqueResult('primitive');
    }
    return evaluated(typeof name.value === 'string' ? `bound ${name.value}` : 'bound ');
}

function boundLength(length: AbstractValue, boundArgumentCount: number): AbstractValue {
    if (!isPrimitiveResult(length)) {
        return opaqueResult('primitive');
    }
    const integer = typeof length.value === 'number' ? Math.trunc(length.value) : 0;
    return evaluated(Math.max(0, (Number.isNaN(integer) ? 0 : integer) - boundArgumentCount));
}

export function boundFunction(invocation: Invocation, context: EvaluationContext): AbstractValue | undefined {
    const target = invocation.thisValue ?? evaluated(undefined);
    if (!isClosureResult(target)) {
        return undefined;
    }
    const name = readProperty(target, 'name', invocation.site, context);
    const length = readProperty(target, 'length', invocation.site, context);
    if (name === undefined || length === undefined) {
        return undefined;
    }
    const values = invocation.values.slice(1);
    return createBoundClosureValue(
        target.value,
        { thisValue: argumentAt(invocation, 0), values },
        { name: boundName(name), length: boundLength(length, values.length) },
        context.allocation
    );
}
