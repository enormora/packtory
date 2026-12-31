import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type ExpressionStatement,
    type ClassDeclaration,
    type Node as TypeScriptMorphNodeType,
    type Statement,
    type VariableStatement
} from 'ts-morph';
import type { SourceTextEdit } from '../../source-transformation/text-edits.ts';
import type { ExpressionPurityChecker } from '../imported-expression-origin.ts';
import { bindingHasOnlyUses } from '../binding-uses.ts';
import type { UnusedValueResolver } from '../evaluation/unused-operand-effects.ts';
import { sourceReplacement, type SourcePart } from './source-replacement.ts';
import { discardedValueSource, residualDeclaration } from './discarded-value.ts';

function replaceStatement(statement: Statement, parts: readonly SourcePart[]): readonly SourceTextEdit[] {
    return sourceReplacement(
        statement,
        TypeScriptMorphNode.isStatemented(statement.getParent())
            ? parts
            : [ '{ ', ...parts, ' }' ]
    );
}

function variableStatementEdits(
    statement: VariableStatement,
    resolveUnused: UnusedValueResolver,
    isPure: ExpressionPurityChecker
): readonly SourceTextEdit[] {
    const kind = statement.getDeclarationKind();
    if (
        statement.hasExportKeyword() || statement.isAmbient() ||
        ![ VariableDeclarationKind.Const, VariableDeclarationKind.Let, VariableDeclarationKind.Var ].includes(kind)
    ) {
        return [];
    }
    const residuals = statement.getDeclarations().map(function (declaration) {
        return { declaration, residual: residualDeclaration(declaration, resolveUnused, isPure) };
    });
    if (
        residuals.every(function ({ residual }) {
            return residual === undefined;
        })
    ) {
        return [];
    }
    const parts = residuals.flatMap(function ({ declaration, residual }): readonly SourcePart[] {
        return residual ?? [ `${kind} `, declaration, ';' ];
    });
    return replaceStatement(statement, parts);
}

function expressionStatementEdits(
    statement: ExpressionStatement,
    resolveUnused: UnusedValueResolver
): readonly SourceTextEdit[] {
    const expression = statement.getExpression();
    if (TypeScriptMorphNode.isStringLiteral(expression)) {
        return [];
    }
    const residual = discardedValueSource(expression, resolveUnused);
    return residual === undefined ? [] : replaceStatement(statement, residual);
}

function classStatementEdits(
    statement: ClassDeclaration,
    resolveUnused: UnusedValueResolver
): readonly SourceTextEdit[] {
    if (
        statement.isExported() || statement.isAmbient() ||
        !bindingHasOnlyUses(statement.getNameNodeOrThrow(), statement, new Set())
    ) {
        return [];
    }
    return resolveUnused(statement) === undefined ? [] : replaceStatement(statement, [ ';' ]);
}

export function unusedStatementEdits(
    node: TypeScriptMorphNodeType,
    resolveUnused: UnusedValueResolver,
    isPure: ExpressionPurityChecker
): readonly SourceTextEdit[] {
    if (TypeScriptMorphNode.isVariableStatement(node)) {
        return variableStatementEdits(node, resolveUnused, isPure);
    }
    if (TypeScriptMorphNode.isClassDeclaration(node)) {
        return classStatementEdits(node, resolveUnused);
    }
    return TypeScriptMorphNode.isExpressionStatement(node) ? expressionStatementEdits(node, resolveUnused) : [];
}
