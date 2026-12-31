import { match } from 'ts-pattern';
import {
    Node as TypeScriptMorphNode,
    VariableDeclarationKind,
    type ClassDeclaration,
    type EnumDeclaration,
    type ExportAssignment,
    type ImportDeclaration,
    type ModuleDeclaration,
    type Statement,
    type VariableStatement
} from 'ts-morph';
import type { ExpressionPurityChecker } from './imported-expression-origin.ts';
import { hasClassImpurity } from './class-purity.ts';
import { describeControlFlowStatementKind } from './control-flow-statement-description.ts';
import { sideEffectAssetImportKind } from './liveness/asset-side-effects.ts';
import { createRuntimeSourceEvaluation } from './evaluation/constant-evaluation.ts';
import { resourceDeclarationIsHarmless } from './evaluation/resource-binding.ts';
import type { ClassPropertyKeyResolver } from './computed-class-key.ts';
import { identifierOf } from './binding-name.ts';

function classifyImportDeclaration(statement: ImportDeclaration): string | undefined {
    return sideEffectAssetImportKind(statement.getModuleSpecifierValue());
}

function classifyExportAssignment(
    statement: ExportAssignment,
    isPure: ExpressionPurityChecker
): string | undefined {
    if (isPure(statement.getExpression())) {
        return undefined;
    }
    return 'export assignment';
}

function classifyClassDeclaration(
    statement: ClassDeclaration,
    isPure: ExpressionPurityChecker,
    propertyKeyFor: ClassPropertyKeyResolver
): string | undefined {
    if (hasClassImpurity(statement, isPure, propertyKeyFor)) {
        return 'class declaration';
    }
    return undefined;
}

function classifyEnumDeclaration(
    statement: EnumDeclaration,
    isPure: ExpressionPurityChecker
): string | undefined {
    if (statement.isConstEnum()) {
        return undefined;
    }
    for (const member of statement.getMembers()) {
        const initializer = member.getInitializer();
        if (initializer !== undefined && !isPure(initializer)) {
            return 'enum declaration';
        }
    }

    return undefined;
}

function classifyModuleDeclaration(statement: ModuleDeclaration): string | undefined {
    if (statement.isAmbient()) {
        return undefined;
    }
    return 'module declaration';
}

function resourceStatementHasEffects(statement: VariableStatement): boolean {
    const kind = statement.getDeclarationKind();
    if (![ VariableDeclarationKind.Using, VariableDeclarationKind.AwaitUsing ].includes(kind)) {
        return false;
    }
    const evaluate = createRuntimeSourceEvaluation(statement.getSourceFile()).primitiveValue;
    return statement.getDeclarations().some(function (declaration) {
        return !resourceDeclarationIsHarmless(kind, declaration, evaluate);
    });
}

function classifyVariableStatement(
    statement: VariableStatement,
    isPure: ExpressionPurityChecker
): string | undefined {
    if (resourceStatementHasEffects(statement)) {
        return 'resource declaration';
    }
    for (const declarator of statement.getDeclarations()) {
        if (identifierOf(declarator.getNameNode()) === undefined) {
            return 'variable binding pattern';
        }
        const initializer = declarator.getInitializer();
        if (initializer !== undefined && !isPure(initializer)) {
            return 'variable initializer';
        }
    }

    return undefined;
}

export function classifyStatement(
    statement: Statement,
    isPure: ExpressionPurityChecker,
    propertyKeyFor: ClassPropertyKeyResolver
): string | undefined {
    return describeControlFlowStatementKind(statement.getKind()) ?? match(statement)
        .when(TypeScriptMorphNode.isImportDeclaration, classifyImportDeclaration)
        .when(TypeScriptMorphNode.isExportAssignment, function (assignment) {
            return classifyExportAssignment(assignment, isPure);
        })
        .when(TypeScriptMorphNode.isClassDeclaration, function (declaration) {
            return classifyClassDeclaration(declaration, isPure, propertyKeyFor);
        })
        .when(TypeScriptMorphNode.isEnumDeclaration, function (declaration) {
            return classifyEnumDeclaration(declaration, isPure);
        })
        .when(TypeScriptMorphNode.isModuleDeclaration, classifyModuleDeclaration)
        .when(TypeScriptMorphNode.isVariableStatement, function (declaration) {
            return classifyVariableStatement(declaration, isPure);
        })
        .when(TypeScriptMorphNode.isExpressionStatement, function () {
            return 'expression statement';
        })
        .otherwise(function () {
            return 'unknown statement';
        });
}
