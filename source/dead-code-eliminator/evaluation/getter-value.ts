import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Expression,
    type GetAccessorDeclaration,
    type ReturnStatement
} from 'ts-morph';
import { returnCreationIsPure } from '../liveness/returned-structure-purity.ts';
import type { PrimitiveEvaluator } from './constant-evaluation.ts';
import type { PrimitiveValue } from './primitive-value.ts';

type KnownPropertyValue = { readonly type: 'value'; readonly value: PrimitiveValue; };

export type UnknownPropertyValue = { readonly type: 'unknown'; };

export type PropertyValue = KnownPropertyValue | UnknownPropertyValue | { readonly type: 'defined'; };

export function propertyValue(expression: Expression, evaluate: PrimitiveEvaluator): PropertyValue {
    const known = evaluate(expression);
    if (known !== undefined) {
        return { type: 'value', value: known.value };
    }
    return { type: returnCreationIsPure(expression, new Set()) ? 'defined' : 'unknown' };
}

function getterReturn(getter: GetAccessorDeclaration): ReturnStatement | undefined {
    const body = getter.getBody()?.asKind(SyntaxKind.Block);
    const statements = body?.getStatements() ?? [];
    return statements.length === 1 ? statements.find(TypeScriptMorphNode.isReturnStatement) : undefined;
}

export function getterValue(getter: GetAccessorDeclaration, evaluate: PrimitiveEvaluator): PropertyValue {
    const statement = getterReturn(getter);
    if (statement === undefined) {
        return { type: 'unknown' };
    }
    const expression = statement.getExpression();
    return expression === undefined ? { type: 'value', value: undefined } : propertyValue(expression, evaluate);
}
