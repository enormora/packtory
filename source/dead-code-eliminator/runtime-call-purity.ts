import { Node as TypeScriptMorphNode, type Expression } from 'ts-morph';
import { hasProp } from 'remeda';
import { collectBindingDependencies } from './exports/binding-dependencies.ts';
import { constantStatement } from './evaluation/constant-binding.ts';
import { unwrapExpression } from './expression-unwrapping.ts';
import { declarationOf } from './evaluation/evaluation-context.ts';
import type { ImportedExpressionOrigin } from './evaluation/abstract-value.ts';
import {
    callResultPath,
    resolveImportedExpressionPropertyPath
} from './imported-expression-origin.ts';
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

function inheritedTargetStep(expression: Expression): TargetOriginStep | undefined {
    const initializer = aliasInitializer(expression);
    if (initializer !== undefined) {
        return { expression: initializer, path: [] };
    }
    if (TypeScriptMorphNode.isPropertyAccessExpression(expression)) {
        return { expression: expression.getExpression(), path: [ expression.getName() ] };
    }
    return TypeScriptMorphNode.isCallExpression(expression)
        ? { expression: expression.getExpression(), path: callResultPath([]) }
        : undefined;
}

function callTargetOrigin(expression: Expression): ImportedExpressionOrigin | undefined {
    const suffix = Array.of<ImportedExpressionOrigin['path']>();
    const leaves = collectBindingDependencies<Expression | ImportedExpressionOrigin>(unwrapExpression(expression), {
        get(node) {
            return hasProp(node, 'from') ? undefined : function* () {
                const origin = resolveImportedExpressionPropertyPath(node);
                if (origin !== undefined) {
                    yield origin;
                    return;
                }
                const step = inheritedTargetStep(node);
                if (step !== undefined) {
                    suffix.push(step.path);
                    yield unwrapExpression(step.expression);
                }
            };
        }
    });
    const origin = leaves.find(function (leaf) {
        return hasProp(leaf, 'from');
    });
    return origin === undefined
        ? undefined
        : { from: origin.from, path: [ ...origin.path, ...suffix.toReversed().flat() ] };
}

export function isRuntimeCallablePure(expression: Expression): boolean {
    const origin = callTargetOrigin(expression);
    return origin !== undefined && exportPurityForOrigin(origin, expression.getSourceFile()) === 'pure-callable';
}
