import { VariableDeclarationKind, type VariableDeclaration, type VariableDeclarationList } from 'ts-morph';
import type { EvaluationContext } from './evaluation-context.ts';
import { initializeLocalBinding } from './binding-evaluation.ts';
import { evaluated } from './primitive-value.ts';
import { resourceBindingIsHarmless } from './resource-binding.ts';
import { readOnlyBinding, writableBinding } from './local-scope.ts';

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

export function declareLocals(list: VariableDeclarationList, context: EvaluationContext): boolean {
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
