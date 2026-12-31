import type { Identifier } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { iterableArrayBindingValue } from './constant-shape.ts';
import { declaredBindingValue } from './declared-binding-read.ts';
import { globalValue } from './global-object.ts';

export function contextFreeIdentifierValue(identifier: Identifier): AbstractValue | undefined {
    return globalValue(identifier) ?? iterableArrayBindingValue(identifier) ?? declaredBindingValue(identifier);
}
