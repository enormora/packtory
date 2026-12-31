import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type IfStatement,
    type Node as TypeScriptMorphNodeType,
    type Statement
} from 'ts-morph';
import type { SourceEvaluation } from '../evaluation/constant-evaluation.ts';
import { conditionOutcome } from '../evaluation/condition-outcome.ts';
import type { SourcePart } from './source-replacement.ts';

function declarationIsHoisted(node: TypeScriptMorphNodeType): boolean {
    if (TypeScriptMorphNode.isVariableDeclarationList(node)) {
        return node.getDeclarationKind() === VariableDeclarationKind.Var;
    }
    return TypeScriptMorphNode.isFunctionDeclaration(node);
}

function hasHoistedDeclarations(statement: Statement | undefined): boolean {
    if (statement === undefined) {
        return false;
    }
    return [ statement, ...statement.getDescendants() ].some(declarationIsHoisted);
}

function selectedStatementSource(selected: Statement | undefined): readonly SourcePart[] {
    if (selected === undefined) {
        return [ ';' ];
    }
    return TypeScriptMorphNode.isBlock(selected) ? [ selected ] : [ '{ ', selected, ' }' ];
}

export function emptyStatement(statement: Statement): boolean {
    return TypeScriptMorphNode.isEmptyStatement(statement) ||
        TypeScriptMorphNode.isBlock(statement) && statement.getStatements().every(emptyStatement);
}

function emptyBranchSource(statement: IfStatement, evaluate: SourceEvaluation): readonly SourcePart[] | undefined {
    const alternative = statement.getElseStatement();
    if (!emptyStatement(statement.getThenStatement()) || alternative !== undefined && !emptyStatement(alternative)) {
        return undefined;
    }
    const expression = statement.getExpression();
    return evaluate.canDiscard(expression) ? [ ';' ] : [ 'void (', expression, ');' ];
}

export function constantBranchSource(
    statement: IfStatement,
    evaluate: SourceEvaluation
): readonly SourcePart[] | undefined {
    const empty = emptyBranchSource(statement, evaluate);
    if (empty !== undefined) {
        return empty;
    }
    const expression = statement.getExpression();
    const condition = conditionOutcome(expression, evaluate, 0).truthy;
    if (
        condition === undefined ||
        [ statement.getThenStatement(), statement.getElseStatement() ].some(hasHoistedDeclarations)
    ) {
        return undefined;
    }
    const selected = selectedStatementSource(condition ? statement.getThenStatement() : statement.getElseStatement());
    return evaluate.canDiscard(expression) ? selected : [ '{ (', expression, '); ', ...selected, ' }' ];
}
