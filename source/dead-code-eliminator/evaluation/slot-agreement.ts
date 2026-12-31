import type { PropertySlot } from './abstract-value.ts';
import { valuesAgree } from './value-equality.ts';

function attributesAgree(base: PropertySlot, current: PropertySlot): boolean {
    return base.writable === current.writable && base.enumerable === current.enumerable &&
        base.configurable === current.configurable;
}

export function slotsAgree(base: PropertySlot | undefined, current: PropertySlot): boolean {
    return base !== undefined && attributesAgree(base, current) && valuesAgree(base.value, current.value) &&
        valuesAgree(base.getter, current.getter) && valuesAgree(base.setter, current.setter);
}
