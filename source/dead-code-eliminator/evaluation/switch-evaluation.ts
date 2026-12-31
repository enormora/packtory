import { Node as TypeScriptMorphNode, type CaseClause, type CaseOrDefaultClause, type SwitchStatement } from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { strictlyEqualResults } from './value-equality.ts';
import { normalCompletion, type Completion } from './completion.ts';

function caseMatches(
    clause: CaseClause,
    discriminant: AbstractValue,
    context: EvaluationContext
): boolean | undefined {
    const candidate = context.evaluate(clause.getExpression(), context);
    return candidate === undefined ? undefined : strictlyEqualResults(candidate, discriminant);
}

function selectClauses(
    clauses: readonly CaseOrDefaultClause[],
    discriminant: AbstractValue,
    context: EvaluationContext
): readonly CaseOrDefaultClause[] | undefined {
    let fallback = clauses.length;
    for (const [ index, clause ] of clauses.entries()) {
        if (!context.consume()) {
            return undefined;
        }
        if (TypeScriptMorphNode.isDefaultClause(clause)) {
            fallback = index;
        } else {
            const matches = caseMatches(clause, discriminant, context);
            if (matches !== false) {
                return matches === undefined ? undefined : clauses.slice(index);
            }
        }
    }
    return clauses.slice(fallback);
}

function executeClause(clause: CaseOrDefaultClause, context: EvaluationContext): Completion | undefined {
    if (!context.consume()) {
        return undefined;
    }
    for (const statement of clause.getStatements()) {
        const completion = context.execute(statement, context);
        if (completion?.type !== 'normal') {
            return completion;
        }
    }
    return normalCompletion;
}

function executeSelectedClauses(
    clauses: readonly CaseOrDefaultClause[],
    context: EvaluationContext
): Completion | undefined {
    for (const clause of clauses) {
        const completion = executeClause(clause, context);
        if (completion?.type !== 'normal') {
            return completion?.type === 'break' ? normalCompletion : completion;
        }
    }
    return normalCompletion;
}

export function evaluateSwitch(branch: SwitchStatement, context: EvaluationContext): Completion | undefined {
    const discriminant = context.evaluate(branch.getExpression(), context);
    if (discriminant === undefined) {
        return undefined;
    }
    const local = { ...context, locals: context.locals.fork() };
    const selected = selectClauses(branch.getClauses(), discriminant, local);
    return selected === undefined ? undefined : executeSelectedClauses(selected, local);
}
