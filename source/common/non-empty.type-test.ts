import { expect, test } from 'tstyche';
import type { NonEmptyTuple } from 'type-fest';
import { isNonEmpty } from './non-empty.ts';

declare const names: readonly string[];

test('a non-empty list has a first element', function () {
    if (isNonEmpty(names)) {
        expect(names).type.toBe<NonEmptyTuple<string>>();
        expect(names[0]).type.toBe<string>();
    }
});

test('an unchecked list does not have a guaranteed first element', function () {
    expect(names[0]).type.toBe<string | undefined>();
    expect(names).type.not.toBeAssignableTo<NonEmptyTuple<string>>();
});
