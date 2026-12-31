import {
    Node as TypeScriptMorphNode,
    type DoStatement,
    type Expression,
    type ForStatement,
    type Statement,
    type WhileStatement
} from 'ts-morph';
import type { EvaluationContext } from './evaluation-context.ts';
import { truthinessOf } from './value-outcome.ts';
import { declareLocals } from './local-declaration.ts';
import { completeIteration, completeLoop, normalCompletion, type Completion } from './completion.ts';

type Loop = {
    readonly body: Statement;
    readonly condition: Expression | undefined;
    readonly incrementor: Expression | undefined;
};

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

export function executeFor(statement: ForStatement, context: EvaluationContext): Completion | undefined {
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

export function executeWhileOrDo(
    statement: DoStatement | WhileStatement,
    context: EvaluationContext
): Completion | undefined {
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
