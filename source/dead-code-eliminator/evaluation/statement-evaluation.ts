import {
    Node as TypeScriptMorphNode,
    type BreakStatement,
    type ContinueStatement,
    type ExpressionStatement,
    type IfStatement,
    type ReturnStatement,
    type VariableStatement,
    type Statement
} from 'ts-morph';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluated } from './primitive-value.ts';
import { evaluateSwitch } from './switch-evaluation.ts';
import { executeStructuredStatement } from './structured-statement-evaluation.ts';
import { truthinessOf } from './value-outcome.ts';
import { declareLocals } from './local-declaration.ts';
import { executeBlock } from './block-evaluation.ts';
import { executeFor, executeWhileOrDo } from './loop-evaluation.ts';
import { normalCompletion, type Completion } from './completion.ts';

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
        : executeStructuredStatement(statement, context);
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
