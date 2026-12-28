import { SyntaxKind } from 'ts-morph';

function createSyntaxKindSet(...kinds: readonly SyntaxKind[]): ReadonlySet<SyntaxKind> {
    return new Set(kinds);
}

export const pureLeafKinds: ReadonlySet<SyntaxKind> = createSyntaxKindSet(
    SyntaxKind.StringLiteral,
    SyntaxKind.NumericLiteral,
    SyntaxKind.BigIntLiteral,
    SyntaxKind.TrueKeyword,
    SyntaxKind.FalseKeyword,
    SyntaxKind.NullKeyword,
    SyntaxKind.RegularExpressionLiteral,
    SyntaxKind.NoSubstitutionTemplateLiteral,
    SyntaxKind.FunctionExpression,
    SyntaxKind.ArrowFunction
);

export const shortCircuitOperators: ReadonlySet<SyntaxKind> = createSyntaxKindSet(
    SyntaxKind.AmpersandAmpersandToken,
    SyntaxKind.BarBarToken,
    SyntaxKind.QuestionQuestionToken
);

export const pureDeclarationKinds: ReadonlySet<SyntaxKind> = createSyntaxKindSet(
    SyntaxKind.FunctionDeclaration,
    SyntaxKind.InterfaceDeclaration,
    SyntaxKind.TypeAliasDeclaration,
    SyntaxKind.ExportDeclaration,
    SyntaxKind.EmptyStatement
);

function describeLoopStatementKind(kind: SyntaxKind): string | undefined {
    if (kind === SyntaxKind.ForStatement) {
        return 'for statement';
    }
    if (kind === SyntaxKind.ForInStatement) {
        return 'for-in statement';
    }
    if (kind === SyntaxKind.ForOfStatement) {
        return 'for-of statement';
    }
    if (kind === SyntaxKind.WhileStatement) {
        return 'while statement';
    }
    return kind === SyntaxKind.DoStatement ? 'do-while statement' : undefined;
}

function describeStructuredStatementKind(kind: SyntaxKind): string | undefined {
    if (kind === SyntaxKind.IfStatement) {
        return 'if statement';
    }
    if (kind === SyntaxKind.SwitchStatement) {
        return 'switch statement';
    }
    if (kind === SyntaxKind.TryStatement) {
        return 'try statement';
    }
    if (kind === SyntaxKind.LabeledStatement) {
        return 'labeled statement';
    }
    return kind === SyntaxKind.Block ? 'block statement' : undefined;
}

export function describeControlFlowStatementKind(kind: SyntaxKind): string | undefined {
    return kind === SyntaxKind.ThrowStatement
        ? 'throw statement'
        : describeStructuredStatementKind(kind) ?? describeLoopStatementKind(kind);
}
