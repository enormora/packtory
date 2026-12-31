import { Node as TypeScriptMorphNode, type Block, type IfStatement, type Statement } from 'ts-morph';
import type { EvaluationContext } from './evaluation-context.ts';
import type { AbstractValue } from './abstract-value.ts';
import { speculativeContext } from './short-circuit-evaluation.ts';
import { hoistBlockFunctions } from './hoisted-locals.ts';
import { eitherResult } from './value-distribution.ts';
import { truthinessOf } from './value-outcome.ts';
import { normalCompletion, type Completion } from './completion.ts';

type BlockStep = { readonly completion: Completion | undefined; readonly returned: readonly AbstractValue[]; };

type EarlyReturnSplit = { readonly returned: AbstractValue; readonly continuation: Statement | undefined; };

function speculativeReturn(branch: Statement | undefined, context: EvaluationContext): AbstractValue | undefined {
    if (branch === undefined) {
        return undefined;
    }
    const speculative = speculativeContext(context);
    const completion = speculative.execute(branch, speculative);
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

export function executeBlock(block: Block, context: EvaluationContext): Completion | undefined {
    return executeStatements(block.getStatements(), hoistBlockFunctions(block, context));
}
