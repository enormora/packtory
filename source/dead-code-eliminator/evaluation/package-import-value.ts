import { isString } from 'remeda';
import { Node as TypeScriptMorphNode, type Expression, type Identifier, type SourceFile } from 'ts-morph';
import { resolveImportedExpressionPath, type ImportedExpressionOrigin } from '../imported-expression-origin.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { AbstractValue } from './abstract-value.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { packageBindingValue } from './package-binding.ts';
import { isPackageSource, packageExportBinding, type PackageBinding } from './package-export.ts';
import { packageGraphIsSelfContained } from './package-module-graph.ts';
import { resolveModuleOnce } from './package-resolution.ts';

function readablePackageSource(origin: ImportedExpressionOrigin, identifier: Expression): SourceFile | undefined {
    const importer = identifier.getSourceFile();
    const source = resolveModuleOnce(evaluationEnvironmentOf(importer).resolveRuntimeModule, origin.from, importer);
    return source !== undefined && isPackageSource(source) && packageGraphIsSelfContained(source) ? source : undefined;
}

function importedPackageBinding(origin: ImportedExpressionOrigin, source: SourceFile): PackageBinding | undefined {
    const name = origin.path.find(isString);
    return name === undefined ? source : packageExportBinding(source, name);
}

export function packageImportValue(
    origin: ImportedExpressionOrigin,
    identifier: Expression
): AbstractValue | undefined {
    const source = readablePackageSource(origin, identifier);
    if (source === undefined) {
        return undefined;
    }
    const binding = importedPackageBinding(origin, source);
    return binding === undefined
        ? undefined
        : packageBindingValue(binding, evaluationEnvironmentOf(source).packageModule);
}

function receiverRoot(expression: Expression): Expression {
    const unwrapped = unwrapExpression(expression);
    return TypeScriptMorphNode.isCallExpression(unwrapped) || TypeScriptMorphNode.isPropertyAccessExpression(unwrapped)
        ? receiverRoot(unwrapped.getExpression())
        : unwrapped;
}

export function readsPackageImport(expression: Expression): boolean {
    return resolveImportedExpressionPath(receiverRoot(expression)) !== undefined;
}

export function packageIdentifierValue(identifier: Identifier): AbstractValue | undefined {
    const origin = resolveImportedExpressionPath(identifier);
    return origin === undefined ? undefined : packageImportValue(origin, identifier);
}
