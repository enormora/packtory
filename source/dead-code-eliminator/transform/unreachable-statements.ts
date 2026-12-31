import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    VariableDeclarationKind,
    type Statement,
    type TryStatement,
    type IfStatement,
    type VariableStatement
} from 'ts-morph';
import type { NonEmptyTuple } from 'type-fest';
import type { SourcePreparation } from '../../source-transformation/source-preparation.ts';
import type { SourceTextEdit } from '../../source-transformation/text-edits.ts';
import { hasDynamicScope } from '../dynamic-scope.ts';
import { collectVariableDeclarationBindings } from '../variable-declaration-bindings.ts';
import { isNonEmpty } from '../../common/non-empty.ts';
import { sourceReplacement, type SourcePart } from './source-replacement.ts';
import { isNamedDeclaration } from './named-declaration-kinds.ts';

type AbruptCompletionProof = (statement: Statement) => boolean;

function branchesCompleteAbruptly(statement: IfStatement, abrupt: AbruptCompletionProof): boolean {
    const alternative = statement.getElseStatement();
    return alternative !== undefined && abrupt(statement.getThenStatement()) && abrupt(alternative);
}

function tryCompletesAbruptly(statement: TryStatement, abrupt: AbruptCompletionProof): boolean {
    const finalizer = statement.getFinallyBlock();
    if (finalizer !== undefined && abrupt(finalizer)) {
        return true;
    }
    const handler = statement.getCatchClause();
    return abrupt(statement.getTryBlock()) && (handler === undefined || abrupt(handler.getBlock()));
}

function completesAbruptly(statement: Statement): boolean {
    if (
        [
            SyntaxKind.ReturnStatement,
            SyntaxKind.ThrowStatement,
            SyntaxKind.BreakStatement,
            SyntaxKind.ContinueStatement
        ]
            .includes(statement.getKind())
    ) {
        return true;
    }
    if (TypeScriptMorphNode.isBlock(statement)) {
        return statement.getStatements().some(completesAbruptly);
    }
    if (TypeScriptMorphNode.isIfStatement(statement)) {
        return branchesCompleteAbruptly(statement, completesAbruptly);
    }
    if (TypeScriptMorphNode.isTryStatement(statement)) {
        return tryCompletesAbruptly(statement, completesAbruptly);
    }
    return false;
}

function statementSequence(node: TypeScriptMorphNode): readonly Statement[] {
    if (
        TypeScriptMorphNode.isBlock(node) || TypeScriptMorphNode.isCaseClause(node) ||
        TypeScriptMorphNode.isDefaultClause(node)
    ) {
        return node.getStatements();
    }
    return [];
}

function declaresBinding(statement: Statement): boolean {
    return [ statement, ...statement.getDescendants() ].some(function (node) {
        return TypeScriptMorphNode.isVariableDeclaration(node) ||
            TypeScriptMorphNode.isStatement(node) && isNamedDeclaration(node);
    });
}

function unreachableVariableSource(statement: VariableStatement): readonly SourcePart[] | undefined {
    const kind = statement.getDeclarationKind();
    if (![ VariableDeclarationKind.Const, VariableDeclarationKind.Let, VariableDeclarationKind.Var ].includes(kind)) {
        return undefined;
    }
    const bindings = statement.getDeclarations().flatMap(collectVariableDeclarationBindings);
    const names = bindings.map(function (binding) {
        return kind === VariableDeclarationKind.Const ? `${binding.name}=void 0` : binding.name;
    });
    const replacement = names.length === 0 ? '' : `${kind} ${names.join(',')};`;
    return replacement === statement.getText() ? undefined : [ replacement ];
}

function unreachableSource(statement: Statement): readonly SourcePart[] | undefined {
    if (TypeScriptMorphNode.isVariableStatement(statement)) {
        return unreachableVariableSource(statement);
    }
    return declaresBinding(statement) || TypeScriptMorphNode.isEmptyStatement(statement) ? undefined : [];
}

export type UnreachableStatementPreparation = Pick<SourcePreparation, 'sourceFile'> & {
    readonly applyEdits: (edits: NonEmptyTuple<SourceTextEdit>) => void;
};

export function removeUnreachableStatements(preparation: UnreachableStatementPreparation): void {
    if (hasDynamicScope(preparation.sourceFile)) {
        return;
    }
    let previousEnd = 0;
    const edits = preparation.sourceFile.getDescendants().flatMap(function (node) {
        if (node.getStart() < previousEnd) {
            return [];
        }
        const statements = statementSequence(node);
        const termination = statements.findIndex(completesAbruptly);
        if (termination === -1) {
            return [];
        }
        return statements.slice(termination + 1).flatMap(function (statement) {
            const replacement = unreachableSource(statement);
            if (replacement === undefined) {
                return [];
            }
            previousEnd = statement.getEnd();
            return sourceReplacement(statement, replacement);
        });
    });
    if (isNonEmpty(edits)) {
        preparation.applyEdits(edits);
    }
}
