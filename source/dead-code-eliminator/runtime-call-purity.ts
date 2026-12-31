import { Node as TypeScriptMorphNode, type Expression } from 'ts-morph';
import { constantStatement } from './evaluation/constant-binding.ts';
import { unwrapExpression } from './expression-unwrapping.ts';
import { declarationOf } from './evaluation/evaluation-context.ts';
import type { ImportedExpressionOrigin } from './evaluation/abstract-value.ts';
import {
    callResultPath,
    resolveImportedExpressionPropertyPath
} from './imported-expression-origin.ts';
import { followChain } from './successor-chain.ts';
import { exportPurityForOrigin } from './liveness/external-purity-summary.ts';

type TargetOriginStep = {
    readonly expression: Expression;
    readonly path: ImportedExpressionOrigin['path'];
};

function aliasInitializer(expression: Expression): Expression | undefined {
    const declaration = declarationOf(expression);
    if (!TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        return undefined;
    }
    return constantStatement(declaration) === undefined
        ? undefined
        : declaration.getInitializer();
}

function targetStep(expression: Expression, path: TargetOriginStep['path']): TargetOriginStep {
    return { expression: unwrapExpression(expression), path };
}

function inheritedTargetStep(step: TargetOriginStep): TargetOriginStep | undefined {
    const { expression, path } = step;
    const initializer = aliasInitializer(expression);
    if (initializer !== undefined) {
        return targetStep(initializer, path);
    }
    if (TypeScriptMorphNode.isPropertyAccessExpression(expression)) {
        return targetStep(expression.getExpression(), [ expression.getName(), ...path ]);
    }
    return TypeScriptMorphNode.isCallExpression(expression)
        ? targetStep(expression.getExpression(), [ ...callResultPath([]), ...path ])
        : undefined;
}

function callTargetOrigin(expression: Expression): ImportedExpressionOrigin | undefined {
    const steps = followChain(targetStep(expression, []), {
        identityOf(step) {
            return step.expression;
        },
        successorOf: inheritedTargetStep
    });
    for (const step of steps) {
        const origin = resolveImportedExpressionPropertyPath(step.expression);
        if (origin !== undefined) {
            return { from: origin.from, path: [ ...origin.path, ...step.path ] };
        }
    }
    return undefined;
}

export function isRuntimeCallablePure(expression: Expression): boolean {
    const origin = callTargetOrigin(expression);
    return origin !== undefined && exportPurityForOrigin(origin, expression.getSourceFile()) === 'pure-callable';
}
