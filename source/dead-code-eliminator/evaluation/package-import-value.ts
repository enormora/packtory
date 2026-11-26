import { isString } from 'remeda';
import { Node as TypeScriptMorphNode, type Expression, type SourceFile } from 'ts-morph';
import { bindingValueIsStable } from '../binding-stability.ts';
import type { ImportedExpressionOrigin } from '../imported-expression-origin.ts';
import { closureResult, type AbstractValue } from './abstract-value.ts';
import { createLocalScope } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { acyclicPackageExportDeclaration, isPackageSource, type PackageExportDeclaration } from './package-export.ts';
import { packageGraphIsAcyclic } from './package-module-graph.ts';

function packageDeclarationValue(declaration: PackageExportDeclaration): AbstractValue | undefined {
    if (TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        const source = declaration.getSourceFile();
        return evaluationEnvironmentOf(source).packageModule(source).bindingValue(declaration);
    }
    return bindingValueIsStable(declaration.getNameNodeOrThrow())
        ? closureResult(declaration, createLocalScope(new Map()))
        : undefined;
}

function importedExportName(origin: ImportedExpressionOrigin): string | undefined {
    return origin.path.find(isString);
}

function readablePackageSource(origin: ImportedExpressionOrigin, identifier: Expression): SourceFile | undefined {
    const importer = identifier.getSourceFile();
    const source = evaluationEnvironmentOf(importer).resolveRuntimeModule(origin.from, importer);
    return source !== undefined && isPackageSource(source) && packageGraphIsAcyclic(source) ? source : undefined;
}

export function packageImportValue(
    origin: ImportedExpressionOrigin,
    identifier: Expression
): AbstractValue | undefined {
    const name = importedExportName(origin);
    if (name === undefined) {
        return undefined;
    }
    const source = readablePackageSource(origin, identifier);
    const declaration = source === undefined ? undefined : acyclicPackageExportDeclaration(source, name);
    return declaration === undefined ? undefined : packageDeclarationValue(declaration);
}
