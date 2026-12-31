import type { AllocatedRecord, ObjectPrototype, TerminalPrototype } from './abstract-value.ts';

export function prototypeChain(prototype: ObjectPrototype): readonly AllocatedRecord[] {
    return prototype === null || typeof prototype === 'string'
        ? []
        : [ prototype, ...prototypeChain(prototype.prototype) ];
}

export function terminalPrototypeOf(prototype: ObjectPrototype): TerminalPrototype {
    return prototype === null || typeof prototype === 'string' ? prototype : terminalPrototypeOf(prototype.prototype);
}
