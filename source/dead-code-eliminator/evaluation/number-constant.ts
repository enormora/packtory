import type { AbstractValue } from './abstract-value.ts';
import { evaluated } from './primitive-value.ts';

export function numberConstant(path: string): AbstractValue | undefined {
    const constants = new Map<string, number>([
        [ 'Number.MAX_SAFE_INTEGER', Number.MAX_SAFE_INTEGER ],
        [ 'Number.MIN_SAFE_INTEGER', Number.MIN_SAFE_INTEGER ],
        [ 'Number.MAX_VALUE', Number.MAX_VALUE ],
        [ 'Number.MIN_VALUE', Number.MIN_VALUE ],
        [ 'Number.EPSILON', Number.EPSILON ],
        [ 'Number.POSITIVE_INFINITY', Number.POSITIVE_INFINITY ],
        [ 'Number.NEGATIVE_INFINITY', Number.NEGATIVE_INFINITY ]
    ]);
    const value = constants.get(path);
    return value === undefined ? undefined : evaluated(value);
}
