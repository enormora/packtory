import type { NonEmptyTuple } from 'type-fest';

export function isNonEmpty<Element>(elements: readonly Element[]): elements is NonEmptyTuple<Element> {
    return elements.length > 0;
}
