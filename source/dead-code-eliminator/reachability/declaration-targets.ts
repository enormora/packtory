import { type Node as TypeScriptMorphNode, SyntaxKind, type Identifier, type ImportDeclaration } from 'ts-morph';
import type { ExportGraph } from '../exports/module-export-model.ts';
import type { DeclarationNodeIndex } from './binding-identifier.ts';

export type IdentifierTargetIndex = DeclarationNodeIndex & {
    readonly exportGraph: ExportGraph | undefined;
};

export type SymbolReference = NonNullable<ReturnType<Identifier['getSymbol']>>;

type IdentifiersByFileAndName = ReadonlyMap<string, ReadonlyMap<string, readonly string[]>>;

function declarationName(declaration: TypeScriptMorphNode): string {
    return declaration.getSymbolOrThrow().getName();
}

function declarationPathTargets(
    declaration: TypeScriptMorphNode,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const name = declarationName(declaration);
    return declarationIndex.identifiersByFileAndName.get(declaration.getSourceFile().getFilePath())?.get(name) ?? [];
}

function isRelativeImport(importDeclaration: ImportDeclaration): boolean {
    return importDeclaration.getModuleSpecifierValue().startsWith('.');
}

function relativeImportTargetPath(
    importDeclaration: ImportDeclaration,
    declarationIndex: IdentifierTargetIndex
): string | undefined {
    const importer = declarationIndex.boundFileByParsedPath.get(importDeclaration.getSourceFile().getFilePath());
    const reference = importer?.referencesBySpecifier.get(importDeclaration.getModuleSpecifierValue());
    return reference?.type === 'local-code' ? reference.targetFilePath : undefined;
}

function targetsByFileAndName(
    identifiersByFileAndName: IdentifiersByFileAndName,
    filePath: string | undefined,
    name: string
): readonly string[] {
    return filePath === undefined ? [] : identifiersByFileAndName.get(filePath)?.get(name) ?? [];
}

function relativeImportBindingTargets(
    declaration: TypeScriptMorphNode,
    name: string,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const importDeclaration = declaration.getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration);
    if (!isRelativeImport(importDeclaration)) {
        return [];
    }

    return targetsByFileAndName(
        declarationIndex.identifiersByTargetFileAndName,
        relativeImportTargetPath(importDeclaration, declarationIndex),
        name
    );
}

function importedName(declaration: TypeScriptMorphNode): string | undefined {
    return declaration.getKind() === SyntaxKind.ImportClause
        ? 'default'
        : declaration.asKind(SyntaxKind.ImportSpecifier)?.getName();
}

function importBindingTargets(
    declaration: TypeScriptMorphNode,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const name = importedName(declaration);
    if (name === undefined) {
        return [];
    }
    return declarationIndex.exportGraph?.importedTargets(declaration) ??
        relativeImportBindingTargets(declaration, name, declarationIndex);
}

function declarationTargets(
    declarations: readonly TypeScriptMorphNode[],
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    return declarations.flatMap(function (declaration) {
        return [
            ...declarationIndex.identifiersByNode.get(declaration) ?? [],
            ...declarationPathTargets(declaration, declarationIndex),
            ...importBindingTargets(declaration, declarationIndex)
        ];
    });
}

export function symbolTargets(
    symbol: SymbolReference,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const aliased = symbol.getAliasedSymbol();
    return [
        ...declarationTargets(symbol.getDeclarations(), declarationIndex),
        ...aliased === undefined ? [] : declarationTargets(aliased.getDeclarations(), declarationIndex)
    ];
}
