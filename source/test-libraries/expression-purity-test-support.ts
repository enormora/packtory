import type { Expression } from 'ts-morph';
import { createExpressionPurityChecker } from '../dead-code-eliminator/expression-purity.ts';
import { establishEvaluationEnvironment } from '../dead-code-eliminator/evaluation/evaluation-environment-establishment.ts';
import { resolveProjectModule } from './project-module-resolver.ts';

export function isPureExpression(expression: Expression): boolean {
    establishEvaluationEnvironment(
        expression.getSourceFile().getProject().getSourceFiles(),
        resolveProjectModule
    );
    return createExpressionPurityChecker()(expression);
}
