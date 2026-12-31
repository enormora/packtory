import {
    Node as TypeScriptMorphNode,
    type Expression,
    type SourceFile
} from 'ts-morph';
import { match } from 'ts-pattern';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { hasClassImpurity } from '../class-purity.ts';
import { arePureCallArguments, type ExpressionPurityChecker } from '../imported-expression-origin.ts';
import type { ClassPropertyKeyResolver } from '../computed-class-key.ts';
import { createRuntimeSourceEvaluation } from './constant-evaluation.ts';
import { createPureCallResolver } from './pure-local-call.ts';
import {
    unusedSequenceEffects,
    unusedLogicalEffects,
    unusedUnaryEffects,
    type UnusedValueResolver
} from './unused-operand-effects.ts';
import { unusedObjectEffects, unusedConstructionEffects } from './unused-creation-effects.ts';

function callCanDisappear(
    expression: Expression,
    isPure: ExpressionPurityChecker,
    canDiscard: ExpressionPurityChecker
): boolean {
    if (!TypeScriptMorphNode.isCallExpression(expression) && !TypeScriptMorphNode.isNewExpression(expression)) {
        return false;
    }
    return isPure(expression) && arePureCallArguments(expression.getArguments(), canDiscard);
}

export function createUnusedValueResolver(
    sourceFile: SourceFile,
    isPure: ExpressionPurityChecker
): UnusedValueResolver {
    const evaluation = createRuntimeSourceEvaluation(sourceFile);
    const callEffects = createPureCallResolver(sourceFile);
    const propertyKeyFor: ClassPropertyKeyResolver = function (expression) {
        const value = evaluation.primitiveValue(expression);
        return value === undefined ? undefined : String(value.value);
    };
    function canDiscard(expression: Expression): boolean {
        return evaluation.canDiscard(expression) ||
            callCanDisappear(unwrapExpression(expression), isPure, canDiscard);
    }
    return function resolveUnused(expression) {
        if (TypeScriptMorphNode.isClassDeclaration(expression)) {
            return hasClassImpurity(expression, canDiscard, propertyKeyFor) ? undefined : [];
        }
        if (canDiscard(expression)) {
            return [];
        }
        const node = unwrapExpression(expression);
        const sequence = unusedSequenceEffects(node, resolveUnused);
        if (sequence !== undefined) {
            return sequence;
        }
        return match(node)
            .when(TypeScriptMorphNode.isClassExpression, function (definition) {
                return hasClassImpurity(definition, canDiscard, propertyKeyFor) ? undefined : [];
            })
            .when(TypeScriptMorphNode.isObjectLiteralExpression, function (object) {
                return unusedObjectEffects(object, resolveUnused, propertyKeyFor);
            })
            .when(TypeScriptMorphNode.isNewExpression, function (construction) {
                return callEffects(construction)?.arguments ??
                    unusedConstructionEffects(construction, canDiscard, propertyKeyFor);
            })
            .when(TypeScriptMorphNode.isCallExpression, function (call) {
                return callEffects(call)?.arguments;
            })
            .otherwise(function () {
                return unusedUnaryEffects(node, resolveUnused) ?? unusedLogicalEffects(node, resolveUnused);
            });
    };
}
