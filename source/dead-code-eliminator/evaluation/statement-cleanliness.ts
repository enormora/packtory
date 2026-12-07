import { Node as TypeScriptMorphNode, type ClassDeclaration, type Expression, type Statement } from 'ts-morph';
import { createOptimisticSourceEvaluation, createSourceEvaluations } from './constant-evaluation.ts';
import type { StatementCleanliness } from './package-state-trust.ts';

function classDeclarationIsClean(declaration: ClassDeclaration): boolean {
    return declaration.getDecorators().length === 0 && declaration.getExtends() === undefined &&
        declaration.getMembers().every(function isInstanceMember(member) {
            return !TypeScriptMorphNode.isClassStaticBlockDeclaration(member) &&
                !(TypeScriptMorphNode.isPropertyDeclaration(member) && member.isStatic());
        });
}

function declarationIsInert(statement: Statement): boolean {
    return [
        TypeScriptMorphNode.isFunctionDeclaration,
        TypeScriptMorphNode.isImportDeclaration,
        TypeScriptMorphNode.isExportDeclaration,
        TypeScriptMorphNode.isInterfaceDeclaration,
        TypeScriptMorphNode.isTypeAliasDeclaration,
        TypeScriptMorphNode.isEmptyStatement
    ]
        .some(function (isKind) {
            return isKind(statement);
        });
}

function declarationIsClean(statement: Statement): boolean {
    return TypeScriptMorphNode.isClassDeclaration(statement)
        ? classDeclarationIsClean(statement)
        : declarationIsInert(statement);
}

function evaluatedExpressions(statement: Statement): readonly Expression[] | undefined {
    if (TypeScriptMorphNode.isVariableStatement(statement)) {
        return statement.getDeclarations().flatMap(function (declaration) {
            const initializer = declaration.getInitializer();
            return initializer === undefined ? [] : [ initializer ];
        });
    }
    if (TypeScriptMorphNode.isExpressionStatement(statement) || TypeScriptMorphNode.isExportAssignment(statement)) {
        return [ statement.getExpression() ];
    }
    return undefined;
}

export function createStatementCleanliness(): StatementCleanliness {
    const evaluations = createSourceEvaluations(createOptimisticSourceEvaluation);
    return function (statement) {
        const expressions = evaluatedExpressions(statement);
        if (expressions === undefined) {
            return declarationIsClean(statement);
        }
        const evaluation = evaluations(statement.getSourceFile());
        return expressions.every(function (expression) {
            return evaluation.knownValue(expression) !== undefined;
        });
    };
}
