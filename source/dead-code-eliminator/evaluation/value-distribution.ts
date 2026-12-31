import { isAlternativesResult, alternativesOf } from './value-alternatives.ts';
import { opaqueResult, isCoercionSafe, type Alternatives, type AbstractValue } from './abstract-value.ts';

const maximumAlternatives = 4;

function isSameAlternative(left: AbstractValue, right: AbstractValue): boolean {
    return Object.is(left.value, right.value);
}

function distinctAlternatives(left: AbstractValue, right: AbstractValue): Alternatives {
    let distinct = alternativesOf(left);
    for (const alternative of alternativesOf(right)) {
        const known = distinct.some(function (candidate) {
            return isSameAlternative(candidate, alternative);
        });
        if (!known) {
            distinct = [ ...distinct, alternative ];
        }
    }
    return distinct;
}

export function eitherResult(left: AbstractValue, right: AbstractValue): AbstractValue {
    const distinct = distinctAlternatives(left, right);
    if (distinct.length === 1) {
        return left;
    }
    return distinct.length > maximumAlternatives
        ? opaqueResult(distinct.every(isCoercionSafe) ? 'primitive' : 'value')
        : { value: { alternatives: distinct } };
}

function joinedWith(
    joined: AbstractValue | undefined,
    evaluateNext: () => AbstractValue | undefined
): AbstractValue | undefined {
    if (joined === undefined) {
        return undefined;
    }
    const next = evaluateNext();
    return next === undefined ? undefined : eitherResult(joined, next);
}

export function distributedResult(
    operand: AbstractValue,
    evaluate: (alternative: AbstractValue) => AbstractValue | undefined
): AbstractValue | undefined {
    const [ first, ...rest ] = alternativesOf(operand);
    let joined = evaluate(first);
    for (const alternative of rest) {
        joined = joinedWith(joined, function () {
            return evaluate(alternative);
        });
    }
    return joined;
}

export function distributedArguments(
    values: readonly AbstractValue[],
    evaluate: (values: readonly AbstractValue[]) => AbstractValue | undefined
): AbstractValue | undefined {
    const alternatives = values.find(isAlternativesResult);
    if (alternatives === undefined) {
        return evaluate(values);
    }
    const position = values.indexOf(alternatives);
    return distributedResult(alternatives, function (alternative) {
        return distributedArguments(values.with(position, alternative), evaluate);
    });
}

export function distributedPairResult(
    left: AbstractValue,
    right: AbstractValue,
    evaluate: (leftAlternative: AbstractValue, rightAlternative: AbstractValue) => AbstractValue | undefined
): AbstractValue | undefined {
    return distributedResult(left, function (leftAlternative) {
        return distributedResult(right, function (rightAlternative) {
            return evaluate(leftAlternative, rightAlternative);
        });
    });
}
