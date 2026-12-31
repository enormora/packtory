import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type Expression,
    type SourceFile,
    type VariableDeclaration,
    type VariableStatement
} from 'ts-morph';
import type { AbstractValue } from './abstract-value.ts';

export type KnownConstants = Pick<ReadonlyMap<VariableDeclaration, AbstractValue>, 'get'>;

export function lexicalStatement(declaration: VariableDeclaration): VariableStatement | undefined {
    const statement = declaration.getVariableStatement();
    if (
        statement === undefined || statement.isAmbient() ||
        ![ VariableDeclarationKind.Const, VariableDeclarationKind.Let ].includes(statement.getDeclarationKind())
    ) {
        return undefined;
    }
    return statement;
}

export function constantStatement(declaration: VariableDeclaration): VariableStatement | undefined {
    const statement = lexicalStatement(declaration);
    return statement?.getDeclarationKind() === VariableDeclarationKind.Const
        ? statement
        : undefined;
}

export function constantInitializer(declaration: VariableDeclaration): Expression | undefined {
    const name = declaration.getNameNode();
    if (!TypeScriptMorphNode.isIdentifier(name)) {
        return undefined;
    }
    return constantStatement(declaration) === undefined ? undefined : declaration.getInitializer();
}

export function createConstantBindingValues(
    source: SourceFile,
    evaluate: (expression: Expression, declaration: VariableDeclaration) => AbstractValue | undefined
): KnownConstants {
    const values = new Map<VariableDeclaration, AbstractValue | undefined>();
    return {
        get(declaration) {
            if (!values.has(declaration) && declaration.getSourceFile() === source) {
                values.set(declaration, undefined);
                const initializer = constantInitializer(declaration);
                values.set(declaration, initializer === undefined ? undefined : evaluate(initializer, declaration));
            }
            return values.get(declaration);
        }
    };
}
