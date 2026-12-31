import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type CallExpression,
    type Identifier,
    type ShorthandPropertyAssignment
} from 'ts-morph';
import type { ExportGraph } from '../exports/module-export-model.ts';
import { callsEvalIdentifier } from '../dynamic-scope.ts';
import { hasTypeAncestor } from '../../source-transformation/type-ancestor-cache.ts';
import { readBindingSyntax } from './binding-syntax.ts';
import {
    buildDeclarationNodeIndex,
    type DeclarationNodeIndex,
    type IndexedFileBindings
} from './binding-identifier.ts';
import { symbolTargets, type IdentifierTargetIndex, type SymbolReference } from './declaration-targets.ts';
import { reExportTargets } from './re-export-targets.ts';
import { namespaceExportTargets } from './namespace-export-targets.ts';
import { dynamicImportTargets } from './dynamic-import-targets.ts';

function observesNamespace(identifier: Identifier): boolean {
    const kind = identifier.getParent().getKind();
    return kind !== SyntaxKind.NamespaceImport && kind !== SyntaxKind.PropertyAccessExpression;
}

function identifierSymbol(identifier: Identifier): SymbolReference | undefined {
    const parent = identifier.getParent();
    return TypeScriptMorphNode.isExportSpecifier(parent)
        ? parent.getLocalTargetSymbol()
        : identifier.getSymbol();
}

function identifierTargets(identifier: Identifier, declarationIndex: IdentifierTargetIndex): readonly string[] {
    const symbol = identifierSymbol(identifier);
    const runtimeReference = !hasTypeAncestor(identifier);
    const index = runtimeReference ? declarationIndex : { ...declarationIndex, exportGraph: undefined };
    return symbol === undefined ? [] : [
        ...symbolTargets(symbol, index),
        ...index.exportGraph?.owns(identifier.getSourceFile()) === true || observesNamespace(identifier)
            ? namespaceExportTargets(symbol, index)
            : []
    ];
}

function shorthandPropertyTargets(
    shorthands: readonly ShorthandPropertyAssignment[],
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const targets: string[] = [];
    for (const shorthand of shorthands) {
        const valueSymbol = shorthand.getValueSymbol();
        if (valueSymbol !== undefined) {
            targets.push(
                ...symbolTargets(valueSymbol, declarationIndex),
                ...namespaceExportTargets(valueSymbol, declarationIndex)
            );
        }
    }
    return targets;
}

function directEvalTargets(
    call: CallExpression,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    if (!callsEvalIdentifier(call) || call.hasQuestionDotToken()) {
        return [];
    }
    const sourceFile = call.getSourceFile();
    return [
        ...Array.from(declarationIndex.identifiersByFileAndName.get(sourceFile.getFilePath())?.values() ?? []).flat(),
        ...sourceFile.getImportDeclarations().flatMap(function (declaration) {
            const symbol = declaration.getNamespaceImport()?.getSymbol();
            return symbol === undefined ? [] : namespaceExportTargets(symbol, declarationIndex);
        })
    ];
}

export function collectIdentifierTargets(
    rootNode: TypeScriptMorphNode,
    declarationIndex: DeclarationNodeIndex,
    exportGraph: ExportGraph | undefined
): Set<string> {
    const index = { ...declarationIndex, exportGraph };
    const syntax = readBindingSyntax(rootNode);
    const targets = new Set([
        ...TypeScriptMorphNode.isExportDeclaration(rootNode)
            ? reExportTargets(rootNode, index)
            : [],
        ...syntax.identifiers.flatMap(function (identifier) {
            return identifierTargets(identifier, index);
        }),
        ...shorthandPropertyTargets(syntax.shorthands, index),
        ...syntax.calls.flatMap(function (call) {
            const dynamicTargets = index.exportGraph?.dynamicTargets(call) ?? dynamicImportTargets(call, index);
            return [ ...dynamicTargets, ...directEvalTargets(call, index) ];
        })
    ]);
    return rootNode.getSourceFile().isDeclarationFile()
        ? targets.difference(declarationIndex.runtimeCompanionIdentifiers)
        : targets;
}

export function survivingDeclarationExports(
    files: readonly IndexedFileBindings[],
    reachable: ReadonlySet<string>
): ReadonlyMap<string, ReadonlySet<string>> {
    const declarations = files.filter(function (file) {
        return file.sourceFile.isDeclarationFile();
    });
    const declarationIndex = buildDeclarationNodeIndex(declarations);
    return new Map(declarations.map(function (file) {
        const surviving = new Set(
            file.sourceFile.getExportSymbols().map(function (symbol) {
                return symbol.getName();
            })
        );
        for (const declaration of file.sourceFile.getExportDeclarations()) {
            for (const specifier of declaration.getNamedExports()) {
                const targets = collectIdentifierTargets(specifier, declarationIndex, undefined);
                if (targets.size > 0 && targets.isDisjointFrom(reachable)) {
                    surviving.delete((specifier.getAliasNode() ?? specifier.getNameNode()).compilerNode.text);
                }
            }
        }
        return [ file.targetFilePath, surviving ] as const;
    }));
}
