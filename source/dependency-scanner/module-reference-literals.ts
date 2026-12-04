import { oneLine } from 'common-tags';
import {
    SyntaxKind,
    ts,
    type CallExpression,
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

function isImportMetadataResolveCall(call: Readonly<CallExpression>): boolean {
    const callee = call.compilerNode.expression;
    return ts.isPropertyAccessExpression(callee) && ts.isMetaProperty(callee.expression) &&
        callee.expression.keywordToken === SyntaxKind.ImportKeyword && callee.name.getText() === 'resolve';
}

function collectImportMetadataResolveLiteral(
    callExpression: Readonly<CallExpression>,
    sourceFile: Readonly<SourceFile>
): StringLiteral {
    const [ first, second ] = callExpression.getArguments();
    const literal = first?.asKind(SyntaxKind.StringLiteral);
    if (literal === undefined || second !== undefined) {
        throw invalidImportMetadataResolveUsage(sourceFile);
    }
    return literal;
}

function getImportMetadataResolveLiterals(
    sourceFile: Readonly<SourceFile>,
    calls: readonly CallExpression[]
): readonly StringLiteral[] {
    return calls.filter(isImportMetadataResolveCall).map(function (call) {
        return collectImportMetadataResolveLiteral(call, sourceFile);
    });
}

export function getModuleReferenceLiterals(sourceFile: Readonly<SourceFile>): readonly StringLiteral[] {
    const imports = sourceFile.getImportStringLiterals();
    const calls = sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression);
    return [
        ...imports,
        ...getImportMetadataResolveLiterals(sourceFile, calls),
        ...getInjectedDynamicImportLiterals(calls)
    ];
}
