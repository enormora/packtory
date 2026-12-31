import type { Alternatives, AlternativesResult, AbstractValue } from './abstract-value.ts';

export function isAlternativesResult(result: AbstractValue): result is AlternativesResult {
    return result.value !== null && typeof result.value === 'object' && Object.hasOwn(result.value, 'alternatives');
}

export function alternativesOf(result: AbstractValue): Alternatives {
    return isAlternativesResult(result) ? result.value.alternatives : [ result ];
}

export function mapAlternatives(
    result: AbstractValue,
    map: (alternative: AbstractValue) => AbstractValue
): AbstractValue {
    if (!isAlternativesResult(result)) {
        return map(result);
    }
    const [ first, ...rest ] = result.value.alternatives;
    return { value: { alternatives: [ map(first), ...rest.map(map) ] } };
}

export function agreedOutcome<Outcome>(
    alternatives: readonly AbstractValue[],
    outcome: (alternative: AbstractValue) => Outcome | undefined
): Outcome | undefined {
    const outcomes = new Set(alternatives.map(outcome));
    const [ agreed ] = outcomes;
    return outcomes.size === 1 ? agreed : undefined;
}
