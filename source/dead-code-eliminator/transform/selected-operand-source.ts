import type { BinaryExpression, ConditionalExpression, Expression } from 'ts-morph';
import type { SourceEvaluation } from '../evaluation/constant-evaluation.ts';
import { conditionOutcome, isShortCircuitOperator, selectsLeft } from '../evaluation/condition-outcome.ts';
import type { SourcePart } from './source-replacement.ts';
import { primitiveSource } from './primitive-source.ts';

function selectedValueSource(expression: Expression, evaluate: SourceEvaluation): readonly SourcePart[] {
    const value = evaluate.primitiveValue(expression);
    const literal = value === undefined ? undefined : primitiveSource(value);
    return literal !== undefined && literal.length <= expression.getWidth()
        ? [ `(${literal})` ]
        : [ '(0, ', expression, ')' ];
}

function afterCondition(
    condition: Expression,
    selected: Expression,
    evaluate: SourceEvaluation
): readonly SourcePart[] {
    const result = selectedValueSource(selected, evaluate);
    return evaluate.canDiscard(condition) ? result : [ '(', condition, ', ', ...result, ')' ];
}

export function conditionalSource(
    expression: ConditionalExpression,
    evaluate: SourceEvaluation
): readonly SourcePart[] | undefined {
    const condition = conditionOutcome(expression.getCondition(), evaluate, 0).truthy;
    if (condition === undefined) {
        return undefined;
    }
    return afterCondition(
        expression.getCondition(),
        condition ? expression.getWhenTrue() : expression.getWhenFalse(),
        evaluate
    );
}

export function shortCircuitSource(
    expression: BinaryExpression,
    evaluate: SourceEvaluation
): readonly SourcePart[] | undefined {
    const operator = expression.getOperatorToken().getKind();
    if (!isShortCircuitOperator(operator)) {
        return undefined;
    }
    const left = expression.getLeft();
    const selected = selectsLeft(operator, conditionOutcome(left, evaluate, 0));
    if (selected === undefined) {
        return undefined;
    }
    return selected
        ? selectedValueSource(left, evaluate)
        : afterCondition(left, expression.getRight(), evaluate);
}
