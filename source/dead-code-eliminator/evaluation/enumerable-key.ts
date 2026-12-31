import { match } from 'ts-pattern';
import type { ForInStatement, Statement } from 'ts-morph';
import { constant, isDefined } from 'remeda';
import {
    isPrimitiveResult,
    objectOfResult,
    type AbstractValue,
    type AllocatedRecord,
    type PropertySlot,
    type SlotEntries,
    type TerminalPrototype
} from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { evaluated } from './primitive-value.ts';
import { nullishOf } from './value-outcome.ts';
import { slotStore } from './slot-store.ts';
import { prototypeChain, terminalPrototypeOf } from './prototype-chain.ts';

export type IterationValue = () => AbstractValue | undefined;

function builtInPrototypeOwners(terminal: TerminalPrototype): readonly string[] | undefined {
    return match(terminal)
        .with('object', function () {
            return [ 'Object' ];
        })
        .with('array', function () {
            return [ 'Array', 'Object' ];
        })
        .with('function', function () {
            return [ 'Function', 'Object' ];
        })
        .otherwise(constant(undefined));
}

function inheritsNoEnumerableKeys(record: AllocatedRecord, site: Statement): boolean {
    const terminal = terminalPrototypeOf(record);
    if (terminal === null) {
        return true;
    }
    const owners = builtInPrototypeOwners(terminal);
    const integrity = intrinsicIntegrityOf(site.getSourceFile());
    return owners?.every(function (owner) {
        return integrity.holdsOnlyBuiltInMembers([ owner, 'prototype' ]);
    }) === true;
}

function chainEntries(record: AllocatedRecord, context: EvaluationContext): SlotEntries | undefined {
    const entries = prototypeChain(record).map(function (current) {
        return slotStore(current, context)?.ownEntries();
    });
    return entries.every(isDefined) ? entries.flat() : undefined;
}

function enumerableKeys(record: AllocatedRecord, context: EvaluationContext): readonly string[] | undefined {
    const entries = chainEntries(record, context);
    const hasSymbolKey = entries?.some(function ([ key ]) {
        return key.startsWith('@@');
    });
    if (entries === undefined || hasSymbolKey === true) {
        return undefined;
    }
    const visible = new Map<string, PropertySlot>();
    for (const [ key, slot ] of entries) {
        if (!visible.has(key)) {
            visible.set(key, slot);
        }
    }
    return Array
        .from(visible)
        .filter(function ([ , slot ]) {
            return slot.enumerable;
        })
        .map(function ([ key ]) {
            return key;
        });
}

export function propertyKeys(
    statement: ForInStatement,
    target: AbstractValue,
    context: EvaluationContext
): readonly IterationValue[] | undefined {
    if (isPrimitiveResult(target)) {
        return nullishOf(target) === true ? [] : undefined;
    }
    const record = objectOfResult(target);
    if (record === undefined || !inheritsNoEnumerableKeys(record, statement)) {
        return undefined;
    }
    return enumerableKeys(record, context)?.map(function (key) {
        return constant(evaluated(key));
    });
}
