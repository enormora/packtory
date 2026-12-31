import { Node as TypeScriptMorphNode, type Expression, type Identifier } from 'ts-morph';
import { resolveImportedExpressionPath } from '../imported-expression-origin.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { AbstractValue, ImportedExpressionOrigin } from './abstract-value.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { packageBindingValue } from './package-binding.ts';
import { readablePackageSource, importedPackageBinding } from './imported-package-binding.ts';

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
