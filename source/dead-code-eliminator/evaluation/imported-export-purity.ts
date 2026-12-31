import { SyntaxKind, type Expression } from 'ts-morph';
import { expressionBindingShapeIsStable } from '../binding-shape-stability.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { resolveImportedExpressionPath } from '../imported-expression-origin.ts';
import { exportPurityForOrigin } from '../liveness/external-purity-summary.ts';
import { isRuntimeCallablePure } from '../runtime-call-purity.ts';
import type { ExportPurity } from '../liveness/object-export-purity.ts';
import type { ImportedExpressionOrigin } from './abstract-value.ts';

export function exportPurity(origin: ImportedExpressionOrigin, expression: Expression): ExportPurity {
    return exportPurityForOrigin(origin, expression.getSourceFile());
}

function originIsModuleNamespace(origin: ImportedExpressionOrigin, expression: Expression): boolean {
    return origin.path.length === 0 || exportPurity(origin, expression) === 'module-namespace';
}

function readsModuleNamespaceMember(expression: Expression): boolean {
    const member = unwrapExpression(expression).asKind(SyntaxKind.PropertyAccessExpression);
    const namespaceOrigin = member === undefined ? undefined : resolveImportedExpressionPath(member.getExpression());
    return namespaceOrigin !== undefined && originIsModuleNamespace(namespaceOrigin, expression);
}

export function shapeIsStable(expression: Expression): boolean {
    return readsModuleNamespaceMember(expression) || expressionBindingShapeIsStable(expression, isRuntimeCallablePure);
}
