import { isPrimitiveResult, type AbstractValue } from './abstract-value.ts';
import type { Invocation } from './evaluation-context.ts';
import { evaluated } from './primitive-value.ts';

type IntrinsicFunction = (invocation: Invocation) => AbstractValue | undefined;

const registeredSymbols = new Map<string, symbol>();

function registeredSymbol(invocation: Invocation): AbstractValue | undefined {
    const key = invocation.values[0] ?? evaluated(undefined);
    if (!isPrimitiveResult(key)) {
        return undefined;
    }
    const name = String(key.value);
    const symbol = registeredSymbols.get(name) ?? Symbol(name);
    registeredSymbols.set(name, symbol);
    return { value: symbol };
}

function intrinsicFunctions(): ReadonlyMap<string, IntrinsicFunction> {
    return new Map([
        [ 'Symbol.for', registeredSymbol ]
    ]);
}

export function applyIntrinsicFunction(path: string, invocation: Invocation): AbstractValue | undefined {
    return intrinsicFunctions().get(path)?.(invocation);
}
