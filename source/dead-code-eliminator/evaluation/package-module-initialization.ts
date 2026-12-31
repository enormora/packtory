import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type SourceFile,
    type Statement,
    type VariableStatement
} from 'ts-morph';
import { opaqueResult, type Allocation, type LocalScope } from './abstract-value.ts';
import { createEvaluationBudget, type EvaluationContext } from './evaluation-context.ts';
import { hoistModuleDeclarations } from './hoisted-locals.ts';
import { createEvaluationContext } from './initial-evaluation-context.ts';
import { evaluated } from './primitive-value.ts';
import type { StateJournal } from './state-journal.ts';
import { createLocalScope, readOnlyBinding, writableBinding } from './local-scope.ts';

const moduleInitializationSteps = 100_000;

export type ModuleInitializationState = {
    readonly allocation: () => Allocation;
    readonly journal: StateJournal;
    readonly trusts: (allocation: Allocation) => boolean;
    readonly fail: () => void;
};

function isModuleLinkage(statement: Statement): boolean {
    return TypeScriptMorphNode.isImportDeclaration(statement) || TypeScriptMorphNode.isExportDeclaration(statement);
}

function executeModuleStatement(statement: Statement, context: EvaluationContext): boolean {
    if (isModuleLinkage(statement)) {
        return true;
    }
    if (TypeScriptMorphNode.isExportAssignment(statement)) {
        return context.evaluate(statement.getExpression(), context) !== undefined;
    }
    return context.execute(statement, context)?.type === 'normal';
}

export type ModuleEvaluation = Pick<EvaluationContext, 'call' | 'readConstant'>;

function moduleContext(
    module: ModuleEvaluation,
    scope: LocalScope,
    state: ModuleInitializationState
): EvaluationContext {
    return {
        ...createEvaluationContext(module.call, module.readConstant),
        locals: scope,
        allocation: state.allocation(),
        journal: state.journal,
        trustsPackageState: state.trusts,
        interpretPackages: true,
        thisValue: evaluated(undefined),
        consume: createEvaluationBudget(moduleInitializationSteps)
    };
}

function bindUnknownDeclarations(statement: VariableStatement, context: EvaluationContext): void {
    const createCell = statement.getDeclarationKind() === VariableDeclarationKind.Const
        ? readOnlyBinding
        : writableBinding;
    for (const declaration of statement.getDeclarations()) {
        if (context.locals.get(declaration) === undefined) {
            context.locals.set(declaration, createCell(opaqueResult('value'), context.allocation));
        }
    }
}

function contextAfter(
    statement: Statement,
    context: EvaluationContext,
    state: ModuleInitializationState
): EvaluationContext {
    if (executeModuleStatement(statement, context)) {
        return context;
    }
    state.fail();
    const next = { ...context, allocation: state.allocation() };
    if (TypeScriptMorphNode.isVariableStatement(statement)) {
        bindUnknownDeclarations(statement, next);
    }
    return next;
}

export function initializeModuleScope(
    source: SourceFile,
    module: ModuleEvaluation,
    state: ModuleInitializationState
): LocalScope {
    const scope = createLocalScope(new Map());
    hoistModuleDeclarations(source, moduleContext(module, scope, state));
    let context = moduleContext(module, scope, state);
    for (const statement of source.getStatements()) {
        context = contextAfter(statement, context, state);
    }
    return scope;
}
