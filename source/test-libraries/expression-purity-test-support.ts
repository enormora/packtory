import type { Expression } from 'ts-morph';
import { createExpressionPurityChecker } from '../dead-code-eliminator/expression-purity.ts';
import { resolveRuntimeModule } from '../dead-code-eliminator/runtime-module-resolution.ts';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';

export function isPureExpression(expression: Expression): boolean {
    establishEvaluationEnvironment(
        expression.getSourceFile().getProject().getSourceFiles(),
        resolveRuntimeModule
    );
    return createExpressionPurityChecker()(expression);
}
