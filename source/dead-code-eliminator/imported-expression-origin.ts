import { isDefined } from 'remeda';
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
    const specifier = declaration.asKind(SyntaxKind.ImportSpecifier);
    if (specifier !== undefined) {
        return {
            from: specifier.getImportDeclaration().getModuleSpecifierValue(),
            path: [ specifier.getName() ]
        };
    }

    const kind = declaration.getKind();
    if (kind !== SyntaxKind.NamespaceImport && kind !== SyntaxKind.ImportClause) {
        return undefined;
    }
    return {
        from: declaration.getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration).getModuleSpecifierValue(),
        path: kind === SyntaxKind.NamespaceImport ? [] : [ 'default' ]
    };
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
    return referencedSymbol(identifier)?.getDeclarations().values().map(importedOriginForDeclaration).find(isDefined);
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
        return importedOriginForIdentifier(unwrapped);
    }
    if (TypeScriptMorphNode.isPropertyAccessExpression(unwrapped)) {
        const base = resolveImportedExpressionPropertyPath(unwrapped.getExpression());
        return base === undefined ? undefined : { from: base.from, path: [ ...base.path, unwrapped.getName() ] };
    }
    return undefined;
}

export { arePureCallArguments };
