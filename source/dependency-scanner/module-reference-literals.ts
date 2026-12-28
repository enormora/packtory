import assert from 'node:assert';
import { oneLine } from 'common-tags';
import {
    Node as TypeScriptMorphNode,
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

type ReferenceCandidates = {
    readonly calls: readonly Readonly<ts.CallExpression>[];
    readonly hasImportType: boolean;
};

function collectReferenceCandidates(source: Readonly<ts.SourceFile>): ReferenceCandidates {
    const calls: ts.CallExpression[] = [];
    let hasImportType = false;
    function visit(node: Readonly<ts.Node>): void {
        if (ts.isCallExpression(node)) {
            calls.push(node);
        }
        hasImportType = hasImportType || ts.isImportTypeNode(node);
        ts.forEachChild(node, visit);
    }
    ts.forEachChild(source, visit);
    return { calls, hasImportType };
}

function collectStaticReferences(sourceFile: Readonly<SourceFile>): readonly StringLiteral[] | undefined {
    const statements = sourceFile.getStatements();
    if (
        statements.some(function (statement) {
            return TypeScriptMorphNode.isImportEqualsDeclaration(statement) ||
                TypeScriptMorphNode.isModuleDeclaration(statement);
        })
    ) {
        return undefined;
    }
    return statements.flatMap(function (statement) {
        if (
            !TypeScriptMorphNode.isImportDeclaration(statement) &&
            !TypeScriptMorphNode.isExportDeclaration(statement)
        ) {
            return [];
        }
        const specifier = statement.getFirstChildByKind(SyntaxKind.StringLiteral);
        return specifier === undefined || specifier.getLiteralValue() === '' ? [] : [ specifier ];
    });
}

function isDynamicModuleCall(call: Readonly<ts.CallExpression>): boolean {
    const callee = call.expression;
    return callee.kind === SyntaxKind.ImportKeyword || ts.isIdentifier(callee) && callee.text === 'require';
}

export function getModuleReferenceLiterals(sourceFile: Readonly<SourceFile>): readonly StringLiteral[] {
    const source = sourceFile.compilerNode;
    const { calls, hasImportType } = collectReferenceCandidates(source);
    const directReferences = hasImportType || calls.some(isDynamicModuleCall) || source.text.includes('/**')
        ? undefined
        : collectStaticReferences(sourceFile);
    const imports = directReferences ?? sourceFile.getImportStringLiterals();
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
