import { constant } from 'remeda';
import {
    Node as TypeScriptMorphNode,
    type ElementAccessExpression,
    type Expression,
    type Identifier,
    type PropertyAccessExpression
} from 'ts-morph';
import { resolveImportedExpressionPropertyPath } from '../imported-expression-origin.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { ImportedExpressionOrigin } from './abstract-value.ts';
import { constantDominatesRead } from './constant-availability.ts';
import { maximumEvaluationDepth } from './evaluation-context.ts';
import type { PrimitiveEvaluator } from './constant-evaluation.ts';
import { declarationOf } from './resolved-declaration.ts';

type FollowOrigin = (expression: Expression) => ImportedExpressionOrigin | undefined;

function aliasOrigin(value: Identifier, follow: FollowOrigin): ImportedExpressionOrigin | undefined {
    const binding = declarationOf(value);
    if (
        !TypeScriptMorphNode.isVariableDeclaration(binding) ||
        !binding.hasInitializer() || !constantDominatesRead(binding, value)
    ) {
        return undefined;
    }
    return follow(binding.getInitializerOrThrow());
}

function memberOrigin(
    value: ElementAccessExpression | PropertyAccessExpression,
    follow: FollowOrigin,
    evaluate: PrimitiveEvaluator
): ImportedExpressionOrigin | undefined {
    const base = follow(value.getExpression());
    if (base === undefined) {
        return undefined;
    }
    if (TypeScriptMorphNode.isPropertyAccessExpression(value)) {
        return { from: base.from, path: [ ...base.path, value.getName() ] };
    }
    const known = evaluate(value.getArgumentExpressionOrThrow());
    return known === undefined
        ? undefined
        : { from: base.from, path: [ ...base.path, String(known.value) ] };
}

function projectedOrigin(
    expression: Expression,
    follow: FollowOrigin,
    evaluate: PrimitiveEvaluator
): ImportedExpressionOrigin | undefined {
    const value = unwrapExpression(expression);
    if (TypeScriptMorphNode.isIdentifier(value)) {
        return aliasOrigin(value, follow);
    }
    return TypeScriptMorphNode.isPropertyAccessExpression(value) || TypeScriptMorphNode.isElementAccessExpression(value)
        ? memberOrigin(value, follow, evaluate)
        : undefined;
}

export function createInitializedImportOrigin(
    evaluate: PrimitiveEvaluator
): (expression: Expression) => ImportedExpressionOrigin | undefined {
    return Array.from({ length: maximumEvaluationDepth }).reduce<FollowOrigin>(
        function allowProjection(follow) {
            return function (expression) {
                return resolveImportedExpressionPropertyPath(expression) ??
                    projectedOrigin(expression, follow, evaluate);
            };
        },
        constant(undefined)
    );
}
