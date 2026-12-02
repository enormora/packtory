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

const controlFlowStatementNames: Readonly<Partial<Record<SyntaxKind, string>>> = {
    [SyntaxKind.IfStatement]: 'if statement',
    [SyntaxKind.ForStatement]: 'for statement',
    [SyntaxKind.ForInStatement]: 'for-in statement',
    [SyntaxKind.ForOfStatement]: 'for-of statement',
    [SyntaxKind.WhileStatement]: 'while statement',
    [SyntaxKind.DoStatement]: 'do-while statement',
    [SyntaxKind.SwitchStatement]: 'switch statement',
    [SyntaxKind.TryStatement]: 'try statement',
    [SyntaxKind.ThrowStatement]: 'throw statement',
    [SyntaxKind.LabeledStatement]: 'labeled statement',
    [SyntaxKind.Block]: 'block statement'
};

export function describeControlFlowStatementKind(kind: SyntaxKind): string | undefined {
    return controlFlowStatementNames[kind];
}
