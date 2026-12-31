import type { Node as TypeScriptMorphNodeType } from 'ts-morph';
import type {
    AbstractValue,
    Allocation,
    BindingCell,
    LocalScope,
    ReadonlyBindingCell,
    WritableBindingCell
} from './abstract-value.ts';

export function readOnlyBinding(value: AbstractValue, allocation: Allocation): ReadonlyBindingCell {
    return { allocation, writable: false, value };
}

export function writableBinding(initial: AbstractValue, allocation: Allocation): WritableBindingCell {
    let value = initial;
    return {
        allocation,
        writable: true,
        get value() {
            return value;
        },
        assign(next) {
            value = next;
            return value;
        }
    };
}

const cellDeclarations = new WeakMap<BindingCell, TypeScriptMorphNodeType>();

export function declarationOfCell(cell: BindingCell): TypeScriptMorphNodeType | undefined {
    return cellDeclarations.get(cell);
}

export function createLocalScope(initial: ReadonlyMap<TypeScriptMorphNodeType, BindingCell>): LocalScope {
    const cells = new Map(initial);
    return {
        get(key) {
            return cells.get(key);
        },
        set(key, cell) {
            cellDeclarations.set(cell, key);
            cells.set(key, cell);
            return cells;
        },
        fork() {
            return createLocalScope(cells);
        },
        bindings() {
            return Array.from(cells);
        }
    };
}
