import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type Block,
    type Node as TypeScriptMorphNodeType,
    type SourceFile,
    type Statement,
    type VariableDeclaration
} from 'ts-morph';
import { identifierOf } from '../binding-name.ts';
import type { ExecutableFunction } from './call-target.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import { createClosureValue } from './function-object.ts';
import { evaluated } from './primitive-value.ts';
import { writableBinding } from './local-scope.ts';
import { declarationOf } from './resolved-declaration.ts';

function hoistedDeclarations(scope: TypeScriptMorphNodeType | undefined): readonly VariableDeclaration[] {
    const declarations: VariableDeclaration[] = [];
    scope?.forEachDescendant(function (node, traversal) {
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

function initializeHoistedVariables(scope: TypeScriptMorphNodeType | undefined, context: EvaluationContext): boolean {
    return hoistedDeclarations(scope).every(function (declaration) {
        const name = identifierOf(declaration.getNameNode());
        if (
            name === undefined || name.getText() === 'arguments' ||
            declarationOf(name) !== declaration
        ) {
            return false;
        }
        context.locals.set(declaration, writableBinding(evaluated(undefined), context.allocation));
        return true;
    });
}

export function initializeHoistedLocals(target: ExecutableFunction, context: EvaluationContext): boolean {
    return initializeHoistedVariables(target.getBody(), context);
}

function bindHoistedFunction(statement: Statement, context: EvaluationContext): void {
    if (TypeScriptMorphNode.isFunctionDeclaration(statement)) {
        const closure = createClosureValue(statement, context.locals, undefined, context.allocation);
        context.locals.set(statement, writableBinding(closure, context.allocation));
    }
}

function bindHoistedFunctions(statements: readonly Statement[], context: EvaluationContext): void {
    for (const statement of statements) {
        bindHoistedFunction(statement, context);
    }
}

export function hoistBlockFunctions(block: Block, context: EvaluationContext): EvaluationContext {
    const local = { ...context, locals: context.locals.fork() };
    bindHoistedFunctions(block.getStatements(), local);
    return local;
}

export function hoistModuleDeclarations(source: SourceFile, context: EvaluationContext): void {
    bindHoistedFunctions(source.getStatements(), context);
    initializeHoistedVariables(source, context);
}
