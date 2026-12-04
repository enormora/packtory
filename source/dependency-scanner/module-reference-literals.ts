import assert from 'node:assert';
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

function isImportMetadataResolveCall(call: Readonly<ts.CallExpression>): boolean {
    const callee = call.expression;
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

function collectCallExpressions(source: Readonly<ts.SourceFile>): readonly Readonly<ts.CallExpression>[] {
    const calls: ts.CallExpression[] = [];
    function visit(node: Readonly<ts.Node>): void {
        if (ts.isCallExpression(node)) {
            calls.push(node);
        }
        ts.forEachChild(node, visit);
    }
    ts.forEachChild(source, visit);
    return calls;
}

export function getModuleReferenceLiterals(sourceFile: Readonly<SourceFile>): readonly StringLiteral[] {
    const imports = sourceFile.getImportStringLiterals();
    const source = sourceFile.compilerNode;
    const calls = collectCallExpressions(source);
    function resolveCallExpression(call: Readonly<ts.CallExpression>): CallExpression {
        const node = sourceFile.getDescendantAtStartWithWidth(call.getStart(source), call.getWidth(source));
        assert.ok(node !== undefined);
        return node.asKindOrThrow(SyntaxKind.CallExpression);
    }
    const importMetadata = calls.filter(isImportMetadataResolveCall).map(function (call) {
        return collectImportMetadataResolveLiteral(resolveCallExpression(call), sourceFile);
    });
    return [ ...imports, ...importMetadata, ...getInjectedDynamicImportLiterals(calls, resolveCallExpression) ];
}
