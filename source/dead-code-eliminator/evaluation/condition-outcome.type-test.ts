import { describe, expect, test } from 'tstyche';
import type { ConditionOutcome, selectsLeft, ShortCircuitKind } from './condition-outcome.ts';

type ConditionSelection = (operator: ShortCircuitKind, outcome: ConditionOutcome) => boolean | undefined;

describe('condition outcome invariants', function () {
    test('a truthy condition cannot be nullish', function () {
        expect<ConditionOutcome>().type.not.toBeAssignableFrom<{ readonly truthy: true; readonly nullish: true; }>();
        expect<typeof selectsLeft>().type.toBe<ConditionSelection>();
    });

    test('a nullish condition is known to be falsy', function () {
        type NullishOutcome = Extract<ConditionOutcome, { readonly nullish: true; }>;

        expect<NullishOutcome['truthy']>().type.toBe<false>();
    });
});
