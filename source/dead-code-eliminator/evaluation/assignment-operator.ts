import { match } from 'ts-pattern';
import { constant } from 'remeda';
import { SyntaxKind } from 'ts-morph';

export function compoundAssignmentOperator(operator: SyntaxKind): SyntaxKind | undefined {
    return match<number>(operator)
        .with(SyntaxKind.PlusEqualsToken, constant(SyntaxKind.PlusToken))
        .with(SyntaxKind.MinusEqualsToken, constant(SyntaxKind.MinusToken))
        .with(SyntaxKind.AsteriskEqualsToken, constant(SyntaxKind.AsteriskToken))
        .with(SyntaxKind.SlashEqualsToken, constant(SyntaxKind.SlashToken))
        .with(SyntaxKind.PercentEqualsToken, constant(SyntaxKind.PercentToken))
        .otherwise(constant(undefined));
}

export function logicalAssignmentOperator(operator: SyntaxKind): SyntaxKind | undefined {
    return match<number>(operator)
        .with(SyntaxKind.AmpersandAmpersandEqualsToken, constant(SyntaxKind.AmpersandAmpersandToken))
        .with(SyntaxKind.BarBarEqualsToken, constant(SyntaxKind.BarBarToken))
        .with(SyntaxKind.QuestionQuestionEqualsToken, constant(SyntaxKind.QuestionQuestionToken))
        .otherwise(constant(undefined));
}
