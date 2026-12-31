import { SyntaxKind, type Expression } from 'ts-morph';
import { expressionBindingShapeIsStable } from '../binding-shape-stability.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { resolveImportedExpressionPath } from '../imported-expression-origin.ts';
import { exportPurityForOrigin } from '../liveness/external-purity-summary.ts';
import { createRuntimeCallablePurityProof } from '../runtime-call-purity.ts';
import type { ExportPurity } from '../liveness/declaration-purity.ts';
import type { ImportedExpressionOrigin } from './abstract-value.ts';
import type { EvaluationEnvironment } from './evaluation-environment.ts';

export function exportPurity(
    origin: ImportedExpressionOrigin,
    expression: Expression,
    environment: EvaluationEnvironment
): ExportPurity {
    return exportPurityForOrigin(origin, expression.getSourceFile(), environment.resolveRuntimeModule);
}

function originIsModuleNamespace(
    origin: ImportedExpressionOrigin,
    expression: Expression,
    environment: EvaluationEnvironment
): boolean {
    return origin.path.length === 0 || exportPurity(origin, expression, environment) === 'module-namespace';
}

function readsModuleNamespaceMember(expression: Expression, environment: EvaluationEnvironment): boolean {
    const member = unwrapExpression(expression).asKind(SyntaxKind.PropertyAccessExpression);
    const namespaceOrigin = member === undefined ? undefined : resolveImportedExpressionPath(member.getExpression());
    return namespaceOrigin !== undefined && originIsModuleNamespace(namespaceOrigin, expression, environment);
}

export function shapeIsStable(expression: Expression, environment: EvaluationEnvironment): boolean {
    return readsModuleNamespaceMember(expression, environment) || expressionBindingShapeIsStable(
        expression,
        createRuntimeCallablePurityProof(environment.resolveRuntimeModule)
    );
}
