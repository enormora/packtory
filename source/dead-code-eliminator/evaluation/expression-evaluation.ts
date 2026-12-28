import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Expression,
    type Node as TypeScriptMorphNodeType
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { EvaluationContext } from './evaluation-context.ts';
import type { AbstractValue } from './abstract-value.ts';
import { evaluateArray } from './array-evaluation.ts';
import { evaluateIdentifier, evaluateMember, packageInterpretationValue } from './reference-evaluation.ts';
import { evaluateRecordExpression } from './record-evaluation.ts';
import { evaluateLiteral } from './literal-evaluation.ts';
import { evaluateBinary, evaluateConditional, evaluateKeywordUnary, evaluateUnary } from './operator-evaluation.ts';

type ExpressionEvaluator = (node: Expression, context: EvaluationContext) => AbstractValue | undefined;

const expressionEvaluators: Readonly<Partial<Record<SyntaxKind, ExpressionEvaluator>>> = {
    [SyntaxKind.Identifier](node, context) {
        return evaluateIdentifier(node.asKindOrThrow(SyntaxKind.Identifier), context);
    },
    [SyntaxKind.PropertyAccessExpression](node, context) {
        return evaluateMember(node.asKindOrThrow(SyntaxKind.PropertyAccessExpression), context);
    },
    [SyntaxKind.BinaryExpression](node, context) {
        return evaluateBinary(node.asKindOrThrow(SyntaxKind.BinaryExpression), context);
    },
    [SyntaxKind.PrefixUnaryExpression](node, context) {
        return evaluateUnary(node.asKindOrThrow(SyntaxKind.PrefixUnaryExpression), context);
    },
    [SyntaxKind.PostfixUnaryExpression](node, context) {
        return evaluateUnary(node.asKindOrThrow(SyntaxKind.PostfixUnaryExpression), context);
    },
    [SyntaxKind.CallExpression](node, context) {
        return context.call(node.asKindOrThrow(SyntaxKind.CallExpression), context);
    },
    [SyntaxKind.ConditionalExpression](node, context) {
        return evaluateConditional(node.asKindOrThrow(SyntaxKind.ConditionalExpression), context);
    },
    [SyntaxKind.VoidExpression](node, context) {
        return evaluateKeywordUnary(node.asKindOrThrow(SyntaxKind.VoidExpression), context);
    },
    [SyntaxKind.TypeOfExpression](node, context) {
        return evaluateKeywordUnary(node.asKindOrThrow(SyntaxKind.TypeOfExpression), context);
    },
    [SyntaxKind.ArrayLiteralExpression](node, context) {
        return evaluateArray(node.asKindOrThrow(SyntaxKind.ArrayLiteralExpression), context);
    }
};

function evaluateOtherExpression(node: Expression, context: EvaluationContext): AbstractValue | undefined {
    return evaluateLiteral(node, context) ?? evaluateRecordExpression(node, context);
}

function expressionValue(node: Expression, context: EvaluationContext): AbstractValue | undefined {
    const evaluate = expressionEvaluators[node.getKind()] ?? evaluateOtherExpression;
    return evaluate(node, context);
}

const unknownExpressions = new WeakMap<EvaluationContext, WeakSet<Expression>>();

function evaluateWithPackageFallback(node: Expression, context: EvaluationContext): AbstractValue | undefined {
    const value = expressionValue(node, context) ?? packageInterpretationValue(node, context, expressionValue);
    if (value === undefined) {
        const expressions = unknownExpressions.get(context) ?? new WeakSet<Expression>();
        expressions.add(node);
        unknownExpressions.set(context, expressions);
    }
    return value;
}

export function evaluateExpression(
    expression: TypeScriptMorphNodeType,
    context: EvaluationContext
): AbstractValue | undefined {
    if (!context.consume() || !TypeScriptMorphNode.isExpression(expression)) {
        return undefined;
    }
    const node = unwrapExpression(expression);
    if (unknownExpressions.get(context)?.has(node) === true) {
        return undefined;
    }
    return evaluateWithPackageFallback(node, context);
}
