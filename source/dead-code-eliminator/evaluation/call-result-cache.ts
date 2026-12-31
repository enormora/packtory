import { isPrimitiveResult, primitiveResult, type AbstractValue } from './abstract-value.ts';
import type { EvaluatedValue, PrimitiveValue } from './primitive-value.ts';

const evaluatingCall = Symbol('Evaluating call');

type NumberIdentity = (value: number) => bigint;

export type CallResults = {
    readonly argument: (value: PrimitiveValue) => CallResults;
    readonly evaluate: (invoke: () => AbstractValue | undefined) => AbstractValue | undefined;
};

export function createNumberIdentity(): NumberIdentity {
    const encoded = new DataView(new ArrayBuffer(Float64Array.BYTES_PER_ELEMENT));
    return function (value) {
        encoded.setFloat64(0, value);
        return encoded.getBigUint64(0);
    };
}

export function primitiveArguments(values: readonly AbstractValue[]): readonly PrimitiveValue[] | undefined {
    return values.every(isPrimitiveResult)
        ? values.map(function (value) {
            return value.value;
        })
        : undefined;
}

export function createCallResults(numberIdentity: NumberIdentity): CallResults {
    const numericArguments = new Map<PrimitiveValue, CallResults>();
    const primitiveArgumentsByValue = new Map<PrimitiveValue, CallResults>();
    let result: EvaluatedValue | typeof evaluatingCall | null = null;
    function evaluateAndCache(invoke: () => AbstractValue | undefined): AbstractValue | undefined {
        const value = invoke();
        result = primitiveResult(value) ?? null;
        return value;
    }

    return {
        argument(value) {
            const numeric = typeof value === 'number';
            const argumentsToEvaluate = numeric ? numericArguments : primitiveArgumentsByValue;
            const key = numeric ? numberIdentity(value) : value;
            const cached = argumentsToEvaluate.get(key);
            if (cached !== undefined) {
                return cached;
            }
            const next = createCallResults(numberIdentity);
            argumentsToEvaluate.set(key, next);
            return next;
        },
        evaluate(invoke) {
            if (result !== null) {
                return result === evaluatingCall ? undefined : result;
            }
            result = evaluatingCall;
            try {
                return evaluateAndCache(invoke);
            } catch (error: unknown) {
                result = null;
                throw error;
            }
        }
    };
}
