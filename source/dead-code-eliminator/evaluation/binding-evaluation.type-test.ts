import { expect, test } from 'tstyche';
import type { ImportedExpressionOrigin } from '../imported-expression-origin.ts';
import type {
    AbstractValue,
    AllocatedRecord,
    ReadonlyEvaluationReference,
    WritableEvaluationReference
} from './abstract-value.ts';
import type { ObjectReadShape } from './object-read-shape.ts';

test('read-only bindings expose values without write access', function () {
    expect<ReadonlyEvaluationReference>().type.not.toBeAssignableTo<WritableEvaluationReference>();
});

test('writing to a writable binding always produces an evaluated value', function () {
    expect<ReturnType<WritableEvaluationReference['assign']>>().type.toBe<AbstractValue>();
});

test('an impure property read cannot promise a known value', function () {
    type PropertyRead = NonNullable<ReturnType<ObjectReadShape['propertyRead']>>;
    type ImpureRead = Extract<PropertyRead, { readonly getIsPure: false; }>;
    expect<ImpureRead['value']['type']>().type.toBe<'unknown'>();
});

test('only opaque objects and callables can carry an imported origin', function () {
    expect<AbstractValue>().type.not.toBeAssignableFrom<{
        readonly value: { readonly opaque: 'array'; readonly origin: ImportedExpressionOrigin; };
    }>();
});

test('allocated records cannot also describe opaque values', function () {
    type MixedValue = {
        readonly propertyReference: AllocatedRecord['propertyReference'];
        readonly opaque: 'object';
        readonly origin: undefined;
    };
    expect<AbstractValue>().type.not.toBeAssignableFrom<{
        readonly value: MixedValue;
    }>();
});
