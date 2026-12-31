import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    VariableDeclarationKind,
    type ForInStatement,
    type ForOfStatement,
    type Statement
} from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import { initializeLocalBinding } from './binding-evaluation.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { intrinsicIntegrityOf } from './evaluation-environment.ts';
import { readProperty } from './object-model.ts';
import { knownArrayLength } from './slot-store.ts';
import { propertyKeys, type IterationValue } from './enumerable-key.ts';
import { completeIteration, completeLoop, normalCompletion, type Completion } from './completion.ts';
import { readOnlyBinding, writableBinding } from './local-scope.ts';

type IterationStatement = ForInStatement | ForOfStatement;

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

function arrayElements(
    statement: ForOfStatement,
    iterated: AbstractValue,
    context: EvaluationContext
): readonly IterationValue[] | undefined {
    const length = knownArrayLength(iterated, context);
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
