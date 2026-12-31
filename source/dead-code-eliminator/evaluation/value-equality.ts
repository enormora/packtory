import { alternativesOf, agreedOutcome } from './value-alternatives.ts';
import { isOpaqueResult, isIntrinsicResult, type AbstractValue } from './abstract-value.ts';

function singleStrictEquality(left: AbstractValue, right: AbstractValue): boolean | undefined {
    if (isOpaqueResult(left) || isOpaqueResult(right)) {
        return undefined;
    }
    if (isIntrinsicResult(left) && isIntrinsicResult(right)) {
        return left.value.intrinsic === right.value.intrinsic ? true : undefined;
    }
    return left.value === right.value;
}

export function strictlyEqualResults(left: AbstractValue, right: AbstractValue): boolean | undefined {
    return agreedOutcome(alternativesOf(left), function (leftAlternative) {
        return agreedOutcome(alternativesOf(right), function (rightAlternative) {
            return singleStrictEquality(leftAlternative, rightAlternative);
        });
    });
}

export function valuesAgree(left: AbstractValue | undefined, right: AbstractValue | undefined): boolean {
    return left === right || left !== undefined && right !== undefined && strictlyEqualResults(left, right) === true;
}
