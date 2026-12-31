import { Node as TypeScriptMorphNode, type Expression, type Node as TypeScriptMorphNodeType } from 'ts-morph';
import { bindingValueIsStable } from '../binding-stability.ts';
import { opaqueResult, type BindingCell, type EvaluationReference } from './abstract-value.ts';
import { declarationOf } from './resolved-declaration.ts';
import { trustsAllocation, type EvaluationContext } from './evaluation-context.ts';

const stableBindings = new WeakMap<TypeScriptMorphNodeType, { readonly stable: boolean; }>();

function declaredName(declaration: TypeScriptMorphNodeType): TypeScriptMorphNodeType | undefined {
    return TypeScriptMorphNode.isBindingNamed(declaration) || TypeScriptMorphNode.isFunctionDeclaration(declaration)
        ? declaration.getNameNode()
        : undefined;
}

function capturedBindingIsStable(declaration: TypeScriptMorphNodeType): boolean {
    const name = declaredName(declaration);
    const known = stableBindings.get(declaration) ?? {
        stable: TypeScriptMorphNode.isIdentifier(name) && bindingValueIsStable(name)
    };
    stableBindings.set(declaration, known);
    return known.stable;
}

function capturedReference(cell: BindingCell, declaration: TypeScriptMorphNodeType): EvaluationReference {
    const stable = !cell.writable || capturedBindingIsStable(declaration);
    return { value: stable ? cell.value : opaqueResult('value') };
}

export function bindingReference(expression: Expression, context: EvaluationContext): EvaluationReference | undefined {
    const declaration = declarationOf(expression) ?? expression;
    const cell = context.locals.get(declaration);
    if (cell === undefined || cell.allocation === context.allocation) {
        return cell;
    }
    return trustsAllocation(cell.allocation, context)
        ? context.journal.cell(cell)
        : capturedReference(cell, declaration);
}
