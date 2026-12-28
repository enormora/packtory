import { Node as TypeScriptMorphNode, SyntaxKind, type Expression, type Identifier, type SourceFile } from 'ts-morph';
import { readSyntaxAnalysis, type SyntaxAnalysisResults } from '../source-transformation/syntax-analysis.ts';
import { unwrapExpression } from './expression-unwrapping.ts';
import { referencedSymbol } from './evaluation/global-reference.ts';

import type { ImportedCallResult, ImportedExpressionOrigin } from './evaluation/abstract-value.ts';

export type ImportedBindingOrigin = {
    readonly from: string;
    readonly path: readonly string[];
};

export function callResultPath<TPath extends ImportedExpressionOrigin['path']>(
    path: TPath
): readonly [...TPath, ImportedCallResult] {
    return [ ...path, { type: 'call-result' } ];
}

export function callResultOrigin(origin: ImportedExpressionOrigin): ImportedExpressionOrigin {
    return { from: origin.from, path: callResultPath(origin.path) };
}

export type ExpressionPurityChecker = (expression: Expression) => boolean;

function importedOriginForDeclaration(declaration: TypeScriptMorphNode): ImportedBindingOrigin | undefined {
    if (TypeScriptMorphNode.isImportSpecifier(declaration)) {
        return {
            from: declaration.getImportDeclaration().getModuleSpecifierValue(),
            path: [ declaration.getName() ]
        };
    }

    if (TypeScriptMorphNode.isNamespaceImport(declaration)) {
        const importDeclaration = declaration.getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration);
        return {
            from: importDeclaration.getModuleSpecifierValue(),
            path: []
        };
    }

    if (TypeScriptMorphNode.isImportClause(declaration)) {
        const importDeclaration = declaration.getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration);
        return {
            from: importDeclaration.getModuleSpecifierValue(),
            path: [ 'default' ]
        };
    }

    return undefined;
}

function readImportedBindingNames(source: SourceFile): ReadonlySet<string | undefined> {
    return new Set(
        source.getDescendantsOfKind(SyntaxKind.ImportDeclaration).flatMap(function (declaration) {
            return [
                declaration.getDefaultImport()?.compilerNode.text,
                declaration.getNamespaceImport()?.compilerNode.text,
                ...declaration.getNamedImports().map(function (namedImport) {
                    return namedImport.getAliasNode()?.compilerNode.text ?? namedImport.getNameNode().compilerNode.text;
                })
            ];
        })
    );
}

const importedBindingNamesResults: SyntaxAnalysisResults<ReadonlySet<string | undefined>> = new WeakMap();

function importedBindingNames(source: SourceFile): ReadonlySet<string | undefined> {
    return readSyntaxAnalysis(source, readImportedBindingNames, importedBindingNamesResults);
}

function importedOriginForIdentifier(identifier: Identifier): ImportedBindingOrigin | undefined {
    if (!importedBindingNames(identifier.getSourceFile()).has(identifier.compilerNode.text)) {
        return undefined;
    }
    const symbol = referencedSymbol(identifier);
    if (symbol === undefined) {
        return undefined;
    }

    for (const declaration of symbol.getDeclarations()) {
        const origin = importedOriginForDeclaration(declaration);
        if (origin !== undefined) {
            return origin;
        }
    }

    return undefined;
}

function arePureCallArguments(
    callArguments: readonly TypeScriptMorphNode[],
    recurse: ExpressionPurityChecker
): boolean {
    return callArguments.every(function (argument) {
        if (TypeScriptMorphNode.isSpreadElement(argument)) {
            return false;
        }
        return TypeScriptMorphNode.isExpression(argument) && recurse(argument);
    });
}

export function resolveImportedExpressionPath(expression: Expression): ImportedBindingOrigin | undefined {
    const identifier = unwrapExpression(expression).asKind(SyntaxKind.Identifier);
    return identifier === undefined ? undefined : importedOriginForIdentifier(identifier);
}

export function resolveImportedExpressionPropertyPath(expression: Expression): ImportedBindingOrigin | undefined {
    const unwrapped = unwrapExpression(expression);
    if (TypeScriptMorphNode.isIdentifier(unwrapped)) {
        return resolveImportedExpressionPath(unwrapped);
    }
    if (TypeScriptMorphNode.isPropertyAccessExpression(unwrapped)) {
        const base = resolveImportedExpressionPropertyPath(unwrapped.getExpression());
        return base === undefined ? undefined : { from: base.from, path: [ ...base.path, unwrapped.getName() ] };
    }
    return undefined;
}

export { arePureCallArguments };
