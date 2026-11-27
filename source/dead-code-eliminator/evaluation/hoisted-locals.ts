import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type Block,
    type Statement,
    type VariableDeclaration
} from 'ts-morph';
import type { ExecutableFunction } from './call-target.ts';
import { declarationOf, type EvaluationContext, writableBinding } from './evaluation-context.ts';
import { createClosureValue } from './function-object.ts';
import { evaluated } from './primitive-value.ts';

function hoistedDeclarations(target: ExecutableFunction): readonly VariableDeclaration[] {
    const declarations: VariableDeclaration[] = [];
    target.getBody()?.forEachDescendant(function (node, traversal) {
        if (
            TypeScriptMorphNode.isFunctionLikeDeclaration(node) || TypeScriptMorphNode.isClassLikeDeclarationBase(node)
        ) {
            traversal.skip();
        } else if (
            TypeScriptMorphNode.isVariableDeclarationList(node) &&
            node.getDeclarationKind() === VariableDeclarationKind.Var
        ) {
            declarations.push(...node.getDeclarations());
        }
    });
    return declarations;
}

export function initializeHoistedLocals(target: ExecutableFunction, context: EvaluationContext): boolean {
    return hoistedDeclarations(target).every(function (declaration) {
        const name = declaration.getNameNode();
        if (
            !TypeScriptMorphNode.isIdentifier(name) || name.getText() === 'arguments' ||
            declarationOf(name) !== declaration
        ) {
            return false;
        }
        context.locals.set(declaration, writableBinding(evaluated(undefined), context.allocation));
        return true;
    });
}

function bindHoistedFunction(statement: Statement, context: EvaluationContext): void {
    if (TypeScriptMorphNode.isFunctionDeclaration(statement)) {
        const closure = createClosureValue(statement, context.locals, undefined, context.allocation);
        context.locals.set(statement, writableBinding(closure, context.allocation));
    }
}

export function hoistBlockFunctions(block: Block, context: EvaluationContext): EvaluationContext {
    const local = { ...context, locals: context.locals.fork() };
    for (const statement of block.getStatements()) {
        bindHoistedFunction(statement, local);
    }
    return local;
}
