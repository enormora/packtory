import { Node as TypeScriptMorphNode, type ClassDeclaration, type Statement, type TryStatement } from 'ts-morph';
import type { EvaluationContext } from './evaluation-context.ts';
import { evaluateClassValue } from './class-value.ts';
import { executeIterationLoop } from './iteration-statement-evaluation.ts';
import { normalCompletion, type Completion } from './completion.ts';
import { writableBinding } from './local-scope.ts';

function completeFinally(completion: Completion, finalCompletion: Completion | undefined): Completion | undefined {
    if (finalCompletion === undefined) {
        return undefined;
    }
    return finalCompletion.type === 'normal' ? completion : finalCompletion;
}

function executeTry(tryStatement: TryStatement, context: EvaluationContext): Completion | undefined {
    const completion = context.execute(tryStatement.getTryBlock(), context);
    const finallyBlock = tryStatement.getFinallyBlock();
    if (completion === undefined || finallyBlock === undefined) {
        return completion;
    }
    return completeFinally(completion, context.execute(finallyBlock, context));
}

function executeClass(declaration: ClassDeclaration, context: EvaluationContext): Completion | undefined {
    const value = evaluateClassValue(declaration, context);
    if (value === undefined) {
        return undefined;
    }
    context.locals.set(declaration, writableBinding(value, context.allocation));
    return normalCompletion;
}

export function executeStructuredStatement(statement: Statement, context: EvaluationContext): Completion | undefined {
    if (TypeScriptMorphNode.isClassDeclaration(statement)) {
        return executeClass(statement, context);
    }
    return TypeScriptMorphNode.isTryStatement(statement)
        ? executeTry(statement, context)
        : executeIterationLoop(statement, context);
}
