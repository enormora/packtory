import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Expression,
    type Identifier,
    type VariableDeclaration
} from 'ts-morph';
import { declarationOf, intrinsicUndefined } from './global-reference.ts';
import { evaluated } from './primitive-value.ts';
import type { AbstractValue } from './abstract-value.ts';
import { constantDominatesRead, constantInitializer, constantStatement } from './lexical-binding.ts';

export type KnownConstants = Pick<ReadonlyMap<VariableDeclaration, AbstractValue>, 'get'>;

export function createConstantBindingValues(
    declarations: readonly VariableDeclaration[],
    evaluate: (expression: Expression, declaration: VariableDeclaration) => AbstractValue | undefined
): KnownConstants {
    const values = new Map<VariableDeclaration, AbstractValue | undefined>();
    const pending = declarations.values();
    function initializeThrough(declaration: VariableDeclaration): void {
        for (const candidate of pending) {
            values.set(candidate, undefined);
            const initializer = constantInitializer(candidate);
            values.set(candidate, initializer === undefined ? undefined : evaluate(initializer, candidate));
            if (candidate === declaration) {
                break;
            }
        }
    }
    return {
        get(declaration) {
            if (!values.has(declaration)) {
                initializeThrough(declaration);
            }
            return values.get(declaration);
        }
    };
}

function constantIsAvailable(
    declaration: VariableDeclaration,
    read: Identifier,
    evaluationRoot: TypeScriptMorphNode
): boolean {
    if (constantDominatesRead(declaration, read)) {
        return true;
    }
    return TypeScriptMorphNode.isSourceFile(constantStatement(declaration)?.getParent()) &&
        constantDominatesRead(declaration, evaluationRoot);
}

export function constantValueFor(
    read: Identifier,
    values: KnownConstants,
    evaluationRoot: TypeScriptMorphNode
): AbstractValue | undefined {
    if (intrinsicUndefined(read)) {
        return evaluated(undefined);
    }
    const declaration = declarationOf(read)?.asKind(SyntaxKind.VariableDeclaration);
    if (declaration === undefined || !constantIsAvailable(declaration, read, evaluationRoot)) {
        return undefined;
    }
    return values.get(declaration);
}
