import type { Node as TypeScriptMorphNode } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { storeOf } from './slot-store.ts';
import { redefinedSlot } from './redefined-slot.ts';
import { descriptorFields } from './property-descriptor.ts';

export type PropertyDefinition = {
    readonly target: AbstractValue;
    readonly key: string;
    readonly descriptor: AbstractValue;
};

export function defineOwnProperty(
    definition: PropertyDefinition,
    site: TypeScriptMorphNode,
    context: EvaluationContext
): boolean {
    const store = storeOf(definition.target, context);
    const fields = descriptorFields(definition.descriptor, { site, context });
    if (store === undefined || fields === undefined) {
        return false;
    }
    const slot = redefinedSlot(fields, store.ownSlot(definition.key));
    return slot !== undefined && store.defineSlot(definition.key, slot);
}
