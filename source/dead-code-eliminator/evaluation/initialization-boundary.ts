import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    VariableDeclarationKind,
    type SourceFile,
    type Statement,
    type VariableStatement,
    type Expression
} from 'ts-morph';
import { returnCreationIsPure } from '../liveness/returned-structure-purity.ts';
import { pureDeclarationKinds } from '../syntax-kind-sets.ts';
import { runtimeImportBindings } from './runtime-import-bindings.ts';
import type { SourceEvaluation } from './constant-evaluation.ts';

type InitializationProof = (expression: Expression) => boolean;

export type SourceEvaluator = (source: SourceFile) => SourceEvaluation;

function variableInitializationBoundary(
    statement: VariableStatement,
    prove: InitializationProof
): number {
    const kinds = [ VariableDeclarationKind.Const, VariableDeclarationKind.Let, VariableDeclarationKind.Var ];
    if (!kinds.includes(statement.getDeclarationKind())) {
        return statement.getStart() + 1;
    }
    const unsafe = statement.getDeclarations().find(function (declaration) {
        const initializer = declaration.getInitializer();
        return declaration.getNameNode().getKind() !== SyntaxKind.Identifier ||
            initializer !== undefined && !prove(initializer);
    });
    return unsafe?.getEnd() ?? Number.POSITIVE_INFINITY;
}

function statementInitializationBoundary(statement: Statement, prove: InitializationProof): number {
    if (TypeScriptMorphNode.isVariableStatement(statement)) {
        return variableInitializationBoundary(statement, prove);
    }
    const safe =
        TypeScriptMorphNode.isExpressionStatement(statement) || TypeScriptMorphNode.isExportAssignment(statement)
            ? prove(statement.getExpression())
            : pureDeclarationKinds.has(statement.getKind()) || TypeScriptMorphNode.isImportDeclaration(statement);
    return safe ? Number.POSITIVE_INFINITY : statement.getStart() + 1;
}

function initializedImports(source: SourceFile): ReadonlySet<TypeScriptMorphNode> {
    const bindings = new Set<TypeScriptMorphNode>();
    for (const declaration of source.getImportDeclarations()) {
        for (const binding of runtimeImportBindings(declaration)) {
            bindings.add(binding);
        }
    }
    return bindings;
}

export function initializationBoundary(sourceFile: SourceFile, evaluateSource: SourceEvaluator): number {
    if (sourceFile.isDeclarationFile()) {
        return 0;
    }
    const evaluation = evaluateSource(sourceFile);
    const imports = initializedImports(sourceFile);
    const prove: InitializationProof = function (expression) {
        return evaluation.canDiscard(expression) || returnCreationIsPure(expression, imports);
    };
    for (const statement of sourceFile.getStatements()) {
        const boundary = statementInitializationBoundary(statement, prove);
        if (boundary !== Number.POSITIVE_INFINITY) {
            return boundary;
        }
    }
    return Number.POSITIVE_INFINITY;
}
