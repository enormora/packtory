import type { NewExpression } from 'ts-morph';
import {
    isClassResult,
    isIntrinsicResult,
    isClosureResult,
    type AbstractValue,
    type CollectionKind
} from './abstract-value.ts';
import { collectionKinds } from './collection-kind.ts';
import { evaluateConstructionEffects } from './construction-evaluation.ts';
import { maximumEvaluationDepth, type EvaluationContext } from './evaluation-context.ts';
import { nonLocalConstructionIsEffectFree } from './intrinsic-construction.ts';
import { nullishOf } from './value-outcome.ts';
import { createCollectionRecord, createOrdinaryRecord } from './allocated-record.ts';
import { regularExpressionValue } from './regular-expression-value.ts';
import { constructedValue, type ConstructorValue } from './instance-construction.ts';

function evaluatesConstructor(target: AbstractValue | undefined): target is ConstructorValue {
    return target !== undefined &&
        (isClosureResult(target) || isClassResult(target) && target.value.classNode.getExtends() === undefined);
}

function declaredConstructionValue(expression: NewExpression, context: EvaluationContext): AbstractValue | undefined {
    const effectFree = evaluateConstructionEffects(expression, context) ||
        nonLocalConstructionIsEffectFree(expression, context);
    return effectFree ? { value: createOrdinaryRecord(context.allocation, 'unknown') } : undefined;
}

function emptyCollectionValue(kind: CollectionKind): IntrinsicConstruction {
    return function (site, context) {
        const empty = site.getArguments().every(function (argument) {
            const value = context.evaluate(argument, context);
            return value !== undefined && nullishOf(value) === true;
        });
        return empty
            ? { value: createCollectionRecord(context.allocation, kind) }
            : declaredConstructionValue(site, context);
    };
}

type IntrinsicConstruction = (site: NewExpression, context: EvaluationContext) => AbstractValue | undefined;

function intrinsicConstructions(): ReadonlyMap<string, IntrinsicConstruction> {
    return new Map([
        [ 'RegExp', regularExpressionValue ],
        ...collectionKinds().map(function (kind) {
            return [ kind, emptyCollectionValue(kind) ] as const;
        })
    ]);
}

export function constructionValue(expression: NewExpression, context: EvaluationContext): AbstractValue | undefined {
    if (context.depth >= maximumEvaluationDepth) {
        return undefined;
    }
    const local = { ...context, depth: context.depth + 1 };
    const target = local.evaluate(expression.getExpression(), local);
    const intrinsicConstruction = target !== undefined && isIntrinsicResult(target)
        ? intrinsicConstructions().get(target.value.intrinsic)
        : undefined;
    if (intrinsicConstruction !== undefined) {
        return intrinsicConstruction(expression, local);
    }
    return evaluatesConstructor(target)
        ? constructedValue(expression, target, local)
        : declaredConstructionValue(expression, context);
}
