import { match } from 'ts-pattern';
import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    VariableDeclarationKind,
    type ForInStatement,
    type ForOfStatement,
    type Statement
} from 'ts-morph';
import { constant, isDefined } from 'remeda';
import {
    isPrimitiveResult,
    nullishOf,
    objectOfResult,
    type AbstractValue,
    type AllocatedRecord,
    type PropertySlot,
    type SlotEntries
} from './abstract-value.ts';
import { initializeLocalBinding } from './binding-evaluation.ts';
import {
    completeIteration,
    completeLoop,
    normalCompletion,
    readOnlyBinding,
    type Completion,
    type EvaluationContext,
    writableBinding
} from './evaluation-context.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import {
    prototypeChain,
    readProperty,
    slotStore,
    terminalPrototypeOf,
    type TerminalPrototype
} from './object-model.ts';
import { evaluated } from './primitive-value.ts';

type IterationStatement = ForInStatement | ForOfStatement;

type IterationValue = () => AbstractValue | undefined;

function boundIterationContext(
    statement: IterationStatement,
    value: AbstractValue,
    context: EvaluationContext
): EvaluationContext | undefined {
    const initializer = statement.getInitializer();
    const kind = TypeScriptMorphNode.isVariableDeclarationList(initializer)
        ? initializer.getDeclarationKind()
        : undefined;
    if (kind !== VariableDeclarationKind.Const && kind !== VariableDeclarationKind.Let) {
        return undefined;
    }
    const local = { ...context, locals: context.locals.fork() };
    const declaration = initializer.getFirstDescendantByKindOrThrow(SyntaxKind.VariableDeclaration);
    const createReference = kind === VariableDeclarationKind.Let ? writableBinding : readOnlyBinding;
    const bound = initializeLocalBinding(declaration, value, createReference, local);
    return bound ? local : undefined;
}

function executeIterationBody(
    statement: IterationStatement,
    value: AbstractValue,
    context: EvaluationContext
): Completion | undefined {
    const local = boundIterationContext(statement, value, context);
    return local === undefined ? undefined : completeIteration(context.execute(statement.getStatement(), local));
}

function iterate(
    statement: IterationStatement,
    values: readonly IterationValue[],
    context: EvaluationContext
): Completion | undefined {
    for (const next of values) {
        const value = next();
        if (value === undefined) {
            return undefined;
        }
        const completion = executeIterationBody(statement, value, context);
        if (completion?.type !== 'normal') {
            return completeLoop(completion);
        }
    }
    return normalCompletion;
}

function arrayLength(array: AllocatedRecord, context: EvaluationContext): number | undefined {
    const store = array.prototype === 'array' ? slotStore(array, context) : undefined;
    const lengthSlot = store?.ownSlot('length');
    return lengthSlot?.kind === 'data' && isPrimitiveResult(lengthSlot.value)
        ? Number(lengthSlot.value.value)
        : undefined;
}

function arrayElements(
    statement: ForOfStatement,
    iterated: AbstractValue,
    context: EvaluationContext
): readonly IterationValue[] | undefined {
    const array = objectOfResult(iterated);
    const length = array === undefined ? undefined : arrayLength(array, context);
    const iteratorIsIntact = intrinsicIntegrityOf(statement.getSourceFile())
        .isIntact([ 'Array', 'prototype', '@@iterator' ]);
    if (length === undefined || !iteratorIsIntact) {
        return undefined;
    }
    return Array.from({ length }, function (_unused, index) {
        return function () {
            return readProperty(iterated, String(index), statement, context);
        };
    });
}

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

function propertyKeys(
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

function executeIterationStatement(
    loop: IterationStatement,
    valuesOf: (target: AbstractValue) => readonly IterationValue[] | undefined,
    context: EvaluationContext
): Completion | undefined {
    const target = context.evaluate(loop.getExpression(), context);
    const values = target === undefined ? undefined : valuesOf(target);
    return values === undefined ? undefined : iterate(loop, values, context);
}

export function executeIterationLoop(statement: Statement, context: EvaluationContext): Completion | undefined {
    if (TypeScriptMorphNode.isForInStatement(statement)) {
        return executeIterationStatement(statement, function (target) {
            return propertyKeys(statement, target, context);
        }, context);
    }
    if (!TypeScriptMorphNode.isForOfStatement(statement) || statement.isAwaited()) {
        return undefined;
    }
    return executeIterationStatement(statement, function (target) {
        return arrayElements(statement, target, context);
    }, context);
}
