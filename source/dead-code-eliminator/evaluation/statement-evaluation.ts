import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type Block,
    type ClassDeclaration,
    type BreakStatement,
    type ContinueStatement,
    type ExpressionStatement,
    type IfStatement,
    type ReturnStatement,
    type VariableStatement,
    type DoStatement,
    type Expression,
    type ForStatement,
    type Statement,
    type VariableDeclaration,
    type VariableDeclarationList,
    type WhileStatement
} from 'ts-morph';
import {
    normalCompletion,
    readOnlyBinding,
    type Completion,
    type EvaluationContext,
    writableBinding
} from './evaluation-context.ts';
import { initializeLocalBinding } from './binding-evaluation.ts';
import { evaluated } from './primitive-value.ts';
import { eitherResult, truthinessOf, type AbstractValue } from './abstract-value.ts';
import { speculativeContext } from './short-circuit-evaluation.ts';
import { resourceBindingIsHarmless } from './resource-binding.ts';
import { evaluateSwitch } from './switch-evaluation.ts';
import { hoistBlockFunctions } from './hoisted-locals.ts';
import { evaluateClassValue } from './class-value.ts';

type Loop = {
    readonly body: Statement;
    readonly condition: Expression | undefined;
    readonly incrementor: Expression | undefined;
};

type BlockStep = { readonly completion: Completion | undefined; readonly returned: readonly AbstractValue[]; };

type EarlyReturnSplit = { readonly returned: AbstractValue; readonly continuation: Statement | undefined; };

function initializeHoistedDeclaration(declaration: VariableDeclaration, context: EvaluationContext): boolean {
    const reference = context.locals.get(declaration);
    if (reference === undefined) {
        return false;
    }
    const initializer = declaration.getInitializer();
    if (initializer === undefined) {
        return true;
    }
    const value = context.evaluate(initializer, context);
    return value !== undefined && reference.assign?.(value) !== undefined;
}

function declareLocal(
    declaration: VariableDeclaration,
    kind: VariableDeclarationKind,
    context: EvaluationContext
): boolean {
    const initializer = declaration.getInitializer();
    const value = initializer === undefined ? evaluated(undefined) : context.evaluate(initializer, context);
    if (value === undefined) {
        return false;
    }
    if (kind === VariableDeclarationKind.Using && !resourceBindingIsHarmless(kind, value)) {
        return false;
    }
    const createReference = kind === VariableDeclarationKind.Let ? writableBinding : readOnlyBinding;
    return initializeLocalBinding(declaration, value, createReference, context);
}

function declareLocals(list: VariableDeclarationList, context: EvaluationContext): boolean {
    const kind = list.getDeclarationKind();
    const kinds = [
        VariableDeclarationKind.Const,
        VariableDeclarationKind.Let,
        VariableDeclarationKind.Using,
        VariableDeclarationKind.Var
    ];
    return kinds.includes(kind) &&
        list.getDeclarations().every(function (declaration) {
            return kind === VariableDeclarationKind.Var
                ? initializeHoistedDeclaration(declaration, context)
                : declareLocal(declaration, kind, context);
        });
}

function speculativeReturn(branch: Statement | undefined, context: EvaluationContext): AbstractValue | undefined {
    if (branch === undefined) {
        return undefined;
    }
    const speculative = speculativeContext(branch, context);
    const completion = speculative?.execute(branch, speculative);
    return completion?.type === 'return' ? completion.value : undefined;
}

function earlyReturnSplit(branch: IfStatement, context: EvaluationContext): EarlyReturnSplit | undefined {
    const thenStatement = branch.getThenStatement();
    const elseStatement = branch.getElseStatement();
    const thenReturn = speculativeReturn(thenStatement, context);
    if (thenReturn !== undefined) {
        return { returned: thenReturn, continuation: elseStatement };
    }
    const elseReturn = speculativeReturn(elseStatement, context);
    return elseReturn === undefined ? undefined : { returned: elseReturn, continuation: thenStatement };
}

function branchWithUnknownCondition(statement: Statement, context: EvaluationContext): IfStatement | undefined {
    if (!TypeScriptMorphNode.isIfStatement(statement)) {
        return undefined;
    }
    const condition = context.evaluate(statement.getExpression(), context);
    return condition !== undefined && truthinessOf(condition) === undefined ? statement : undefined;
}

function executeBlockStatement(statement: Statement, context: EvaluationContext): BlockStep | undefined {
    const branch = branchWithUnknownCondition(statement, context);
    if (branch === undefined) {
        return { completion: context.execute(statement, context), returned: [] };
    }
    const split = earlyReturnSplit(branch, context);
    if (split === undefined) {
        return undefined;
    }
    const completion = split.continuation === undefined
        ? normalCompletion
        : context.execute(split.continuation, context);
    return { completion, returned: [ split.returned ] };
}

function completeWithPendingReturns(
    completion: Completion | undefined,
    pendingReturns: readonly AbstractValue[]
): Completion | undefined {
    if (pendingReturns.length === 0) {
        return completion;
    }
    return completion?.type === 'return'
        ? { type: 'return', value: pendingReturns.reduce(eitherResult, completion.value) }
        : undefined;
}

function executeStatements(statements: readonly Statement[], context: EvaluationContext): Completion | undefined {
    let pendingReturns: readonly AbstractValue[] = [];
    for (const child of statements) {
        const step = executeBlockStatement(child, context);
        if (step === undefined) {
            return undefined;
        }
        pendingReturns = [ ...pendingReturns, ...step.returned ];
        if (step.completion?.type !== 'normal') {
            return completeWithPendingReturns(step.completion, pendingReturns);
        }
    }
    return completeWithPendingReturns(normalCompletion, pendingReturns);
}

function executeBlock(block: Block, context: EvaluationContext): Completion | undefined {
    return executeStatements(block.getStatements(), hoistBlockFunctions(block, context));
}

function completeIteration(completion: Completion | undefined): Completion | undefined {
    return completion?.type === 'continue' ? normalCompletion : completion;
}

function completeLoop(completion: Completion | undefined): Completion | undefined {
    return completion?.type === 'break' ? normalCompletion : completion;
}

function executeIteration(loop: Loop, context: EvaluationContext): Completion | undefined {
    const { body, incrementor } = loop;
    const completion = completeIteration(context.execute(body, context));
    if (completion?.type !== 'normal') {
        return completion;
    }
    return incrementor !== undefined && context.evaluate(incrementor, context) === undefined
        ? undefined
        : normalCompletion;
}

function loopContinues(condition: Expression | undefined, context: EvaluationContext): boolean | undefined {
    if (condition === undefined) {
        return true;
    }
    const value = context.evaluate(condition, context);
    return value === undefined ? undefined : truthinessOf(value);
}

function iterateLoop(
    loop: Loop,
    context: EvaluationContext
): Completion | undefined {
    while (context.consume()) {
        const continues = loopContinues(loop.condition, context);
        if (continues !== true) {
            return continues === false ? normalCompletion : undefined;
        }
        const completion = executeIteration(loop, context);
        if (completion?.type !== 'normal') {
            return completeLoop(completion);
        }
    }
    return undefined;
}

function initializeFor(statement: ForStatement, context: EvaluationContext): boolean {
    const initializer = statement.getInitializer();
    if (initializer === undefined) {
        return true;
    }
    return TypeScriptMorphNode.isVariableDeclarationList(initializer)
        ? declareLocals(initializer, context)
        : context.evaluate(initializer, context) !== undefined;
}

function executeFor(statement: ForStatement, context: EvaluationContext): Completion | undefined {
    const local = { ...context, locals: context.locals.fork() };
    if (!initializeFor(statement, local)) {
        return undefined;
    }
    return iterateLoop({
        body: statement.getStatement(),
        condition: statement.getCondition(),
        incrementor: statement.getIncrementor()
    }, local);
}

function executeWhileOrDo(statement: DoStatement | WhileStatement, context: EvaluationContext): Completion | undefined {
    const local = { ...context, locals: context.locals.fork() };
    const loop = { body: statement.getStatement(), condition: statement.getExpression(), incrementor: undefined };
    if (TypeScriptMorphNode.isDoStatement(statement)) {
        const completion = executeIteration(loop, local);
        if (completion?.type !== 'normal') {
            return completeLoop(completion);
        }
    }
    return iterateLoop(loop, local);
}

function executeBreak(statement: BreakStatement): Completion | undefined {
    return statement.getLabel() === undefined ? { type: 'break' } : undefined;
}

function executeContinue(statement: ContinueStatement): Completion | undefined {
    return statement.getLabel() === undefined
        ? { type: 'continue' }
        : undefined;
}

function executeReturn(statement: ReturnStatement, context: EvaluationContext): Completion | undefined {
    const expression = statement.getExpression();
    const value = expression === undefined ? evaluated(undefined) : context.evaluate(expression, context);
    return value === undefined ? undefined : { type: 'return', value };
}

function executeIf(branch: IfStatement, context: EvaluationContext): Completion | undefined {
    const condition = context.evaluate(branch.getExpression(), context);
    if (condition === undefined) {
        return undefined;
    }
    const truthy = truthinessOf(condition);
    if (truthy === undefined) {
        return undefined;
    }
    const selected = truthy ? branch.getThenStatement() : branch.getElseStatement();
    return selected === undefined ? normalCompletion : context.execute(selected, context);
}

function executeClass(declaration: ClassDeclaration, context: EvaluationContext): Completion | undefined {
    const value = evaluateClassValue(declaration, context);
    if (value === undefined) {
        return undefined;
    }
    context.locals.set(declaration, writableBinding(value, context.allocation));
    return normalCompletion;
}

function executeVariable(statement: VariableStatement, context: EvaluationContext): Completion | undefined {
    return declareLocals(statement.getDeclarationList(), context)
        ? normalCompletion
        : undefined;
}

function executeExpression(statement: ExpressionStatement, context: EvaluationContext): Completion | undefined {
    const expression = statement.getExpression();
    return context.evaluate(expression, context) === undefined ? undefined : normalCompletion;
}

function executeLoopStatement(statement: Statement, context: EvaluationContext): Completion | undefined {
    if (TypeScriptMorphNode.isForStatement(statement)) {
        return executeFor(statement, context);
    }
    return TypeScriptMorphNode.isWhileStatement(statement) || TypeScriptMorphNode.isDoStatement(statement)
        ? executeWhileOrDo(statement, context)
        : undefined;
}

function executeControlFlow(statement: Statement, context: EvaluationContext): Completion | undefined {
    if (TypeScriptMorphNode.isIfStatement(statement)) {
        return executeIf(statement, context);
    }
    if (TypeScriptMorphNode.isSwitchStatement(statement)) {
        return evaluateSwitch(statement, context);
    }
    if (TypeScriptMorphNode.isBreakStatement(statement)) {
        return executeBreak(statement);
    }
    if (TypeScriptMorphNode.isContinueStatement(statement)) {
        return executeContinue(statement);
    }
    return executeLoopStatement(statement, context);
}

function executeDeclaration(statement: Statement, context: EvaluationContext): Completion | undefined {
    if (TypeScriptMorphNode.isVariableStatement(statement)) {
        return executeVariable(statement, context);
    }
    if (TypeScriptMorphNode.isClassDeclaration(statement)) {
        return executeClass(statement, context);
    }
    return TypeScriptMorphNode.isEmptyStatement(statement) || TypeScriptMorphNode.isFunctionDeclaration(statement)
        ? normalCompletion
        : executeControlFlow(statement, context);
}

function statementCompletion(statement: Statement, context: EvaluationContext): Completion | undefined {
    if (TypeScriptMorphNode.isBlock(statement)) {
        return executeBlock(statement, context);
    }
    if (TypeScriptMorphNode.isReturnStatement(statement)) {
        return executeReturn(statement, context);
    }
    if (TypeScriptMorphNode.isExpressionStatement(statement)) {
        return executeExpression(statement, context);
    }
    return executeDeclaration(statement, context);
}

export function evaluateStatement(statement: Statement, context: EvaluationContext): Completion | undefined {
    return context.consume() ? statementCompletion(statement, context) : undefined;
}
