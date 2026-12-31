import {
    Node as TypeScriptMorphNode,
    type Expression,
    type Node as TypeScriptMorphNodeType,
    type SourceFile
} from 'ts-morph';
import { globalPathOf, globalPropertyKeyOf, type GlobalPath } from './global-path.ts';
import { createRuntimeSourceEvaluation, type SourceEvaluation } from './constant-evaluation.ts';

const keyEvaluations = new WeakMap<SourceFile, SourceEvaluation>();

function evaluateKey(expression: Expression): string | undefined {
    const source = expression.getSourceFile();
    const evaluation = keyEvaluations.get(source) ?? createRuntimeSourceEvaluation(source);
    keyEvaluations.set(source, evaluation);
    const value = evaluation.primitiveValue(expression);
    return value === undefined ? undefined : String(value.value);
}

export function pathOf(node: TypeScriptMorphNodeType | undefined): GlobalPath | undefined {
    return TypeScriptMorphNode.isExpression(node) ? globalPathOf(node, evaluateKey) : undefined;
}

export function keyOf(node: TypeScriptMorphNodeType | undefined): string | undefined {
    return TypeScriptMorphNode.isExpression(node) ? globalPropertyKeyOf(node, evaluateKey) : undefined;
}
