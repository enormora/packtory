import { oneLine } from 'common-tags';
import {
    SyntaxKind,
    type CallExpression,
    type PropertyAccessExpression,
    type SourceFile,
    type StringLiteral
} from 'ts-morph';
import { getInjectedDynamicImportLiterals } from './injected-dynamic-imports.ts';

function invalidImportMetadataResolveUsage(sourceFile: Readonly<SourceFile>): Error {
    return new Error(
        oneLine`Invalid import.meta.resolve() usage in file "${sourceFile.getFilePath()}":
            only a single static string literal argument is supported`
    );
}

function isImportMetadataResolveCallee(callee: Readonly<PropertyAccessExpression>): boolean {
    const metadataProperty = callee.getExpression().asKind(SyntaxKind.MetaProperty);
    return metadataProperty?.getKeywordToken() === SyntaxKind.ImportKeyword &&
        callee.getNameNode().getText() === 'resolve';
}

function collectImportMetadataResolveLiteral(
    callExpression: Readonly<CallExpression>,
    sourceFile: Readonly<SourceFile>
): StringLiteral | undefined {
    const callee = callExpression.getExpression().asKind(SyntaxKind.PropertyAccessExpression);
    if (callee === undefined || !isImportMetadataResolveCallee(callee)) {
        return undefined;
    }
    const [ first, second ] = callExpression.getArguments();
    if (first === undefined || second !== undefined) {
        throw invalidImportMetadataResolveUsage(sourceFile);
    }
    const literal = first.asKind(SyntaxKind.StringLiteral);
    if (literal === undefined) {
        throw invalidImportMetadataResolveUsage(sourceFile);
    }
    return literal;
}

function getImportMetadataResolveLiterals(sourceFile: Readonly<SourceFile>): readonly StringLiteral[] {
    const literals: StringLiteral[] = [];
    for (const callExpression of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        const literal = collectImportMetadataResolveLiteral(callExpression, sourceFile);
        if (literal !== undefined) {
            literals.push(literal);
        }
    }
    return literals;
}

export function getModuleReferenceLiterals(sourceFile: Readonly<SourceFile>): readonly StringLiteral[] {
    return [
        ...sourceFile.getImportStringLiterals(),
        ...getImportMetadataResolveLiterals(sourceFile),
        ...getInjectedDynamicImportLiterals(sourceFile)
    ];
}
