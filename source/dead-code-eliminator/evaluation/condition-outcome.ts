import { Node as TypeScriptMorphNode, SyntaxKind, type BinaryExpression, type Expression } from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { shortCircuitOperators } from '../syntax-kind-sets.ts';
import { maximumEvaluationDepth } from './evaluation-context.ts';
import { knownConditionOf, type AbstractValue } from './abstract-value.ts';

type ConditionFacts<TTruthy, TNullish> = {
    readonly truthy: TTruthy;
    readonly nullish: TNullish;
};

type Conditions = {
    readonly unknown: ConditionFacts<undefined, undefined>;
    readonly truthy: ConditionFacts<true, false>;
    readonly nullish: ConditionFacts<false, true>;
    readonly falsyNonNullish: ConditionFacts<false, false>;
    readonly falsy: ConditionFacts<false, undefined>;
    readonly nonNullish: ConditionFacts<undefined, false>;
};

export type ConditionOutcome = Conditions[keyof Conditions];
type ConditionValue = (expression: Expression) => AbstractValue | undefined;

const outcomes: Conditions = {
    unknown: { truthy: undefined, nullish: undefined },
    truthy: { truthy: true, nullish: false },
    nullish: { truthy: false, nullish: true },
    falsyNonNullish: { truthy: false, nullish: false },
    falsy: { truthy: false, nullish: undefined },
    nonNullish: { truthy: undefined, nullish: false }
};

type BooleanShortCircuitKind = SyntaxKind.AmpersandAmpersandToken | SyntaxKind.BarBarToken;
export type ShortCircuitKind = BooleanShortCircuitKind | SyntaxKind.QuestionQuestionToken;

export function isShortCircuitOperator(operator: SyntaxKind): operator is ShortCircuitKind {
    return shortCircuitOperators.has(operator);
}

export function selectsLeft(operator: ShortCircuitKind, outcome: ConditionOutcome): boolean | undefined {
    if (operator === SyntaxKind.AmpersandAmpersandToken) {
        return outcome.truthy === undefined ? undefined : !outcome.truthy;
    }
    if (operator === SyntaxKind.BarBarToken) {
        return outcome.truthy;
    }
    return outcome.nullish === undefined ? undefined : !outcome.nullish;
}

function logicalOutcome(operator: ShortCircuitKind, right: ConditionOutcome): ConditionOutcome {
    if (operator === SyntaxKind.AmpersandAmpersandToken && right.truthy === false) {
        return outcomes.falsy;
    }
    return operator === SyntaxKind.BarBarToken && right.truthy === true
        ? outcomes.truthy
        : outcomes.unknown;
}

function shortCircuitOutcome(
    node: BinaryExpression,
    operator: ShortCircuitKind,
    outcomeOf: (expression: Expression) => ConditionOutcome
): ConditionOutcome {
    const left = outcomeOf(node.getLeft());
    const selected = selectsLeft(operator, left);
    if (selected === true) {
        return left;
    }
    const right = outcomeOf(node.getRight());
    return selected === false ? right : logicalOutcome(operator, right);
}

function binaryOutcome(
    node: BinaryExpression,
    outcomeOf: (expression: Expression) => ConditionOutcome
): ConditionOutcome {
    const operator = node.getOperatorToken().getKind();
    if (operator === SyntaxKind.CommaToken) {
        return outcomeOf(node.getRight());
    }
    return isShortCircuitOperator(operator) ? shortCircuitOutcome(node, operator, outcomeOf) : outcomes.unknown;
}

function isTruthyCreationKind(kind: SyntaxKind): boolean {
    return kind === SyntaxKind.ObjectLiteralExpression ||
        kind === SyntaxKind.ArrayLiteralExpression ||
        kind === SyntaxKind.FunctionExpression ||
        kind === SyntaxKind.ArrowFunction ||
        kind === SyntaxKind.TypeOfExpression;
}

function creationOutcome(node: Expression): ConditionOutcome {
    const ordinaryClass = TypeScriptMorphNode.isClassExpression(node) && node.getDecorators().length === 0;
    return ordinaryClass || isTruthyCreationKind(node.getKind()) ? outcomes.truthy : outcomes.unknown;
}

function negatedOutcome(outcome: ConditionOutcome): ConditionOutcome {
    const { truthy } = outcome;
    if (truthy === undefined) {
        return outcomes.nonNullish;
    }
    return truthy ? outcomes.falsyNonNullish : outcomes.truthy;
}

function syntaxOutcome(
    node: Expression,
    outcomeOf: (expression: Expression) => ConditionOutcome
): ConditionOutcome {
    if (TypeScriptMorphNode.isVoidExpression(node)) {
        return outcomes.nullish;
    }
    if (TypeScriptMorphNode.isPrefixUnaryExpression(node)) {
        return node.getOperatorToken() === SyntaxKind.ExclamationToken
            ? negatedOutcome(outcomeOf(node.getOperand()))
            : outcomes.unknown;
    }
    return TypeScriptMorphNode.isBinaryExpression(node) ? binaryOutcome(node, outcomeOf) : creationOutcome(node);
}

export function conditionOutcome(
    expression: Expression,
    knownValue: ConditionValue,
    depth: number
): ConditionOutcome {
    if (depth >= maximumEvaluationDepth) {
        return outcomes.unknown;
    }
    const value = knownValue(expression);
    const condition = value === undefined ? undefined : knownConditionOf(value);
    if (condition !== undefined) {
        return outcomes[condition];
    }
    return syntaxOutcome(unwrapExpression(expression), function (operand) {
        return conditionOutcome(operand, knownValue, depth + 1);
    });
}
