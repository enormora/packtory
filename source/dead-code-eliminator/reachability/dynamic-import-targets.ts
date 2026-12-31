import { Node as TypeScriptMorphNode, SyntaxKind, type CallExpression, type SourceFile } from 'ts-morph';
import { dynamicImportProperties } from './dynamic-import-properties.ts';
import { symbolTargets, type IdentifierTargetIndex } from './declaration-targets.ts';
import { reExportTargets } from './re-export-targets.ts';

function observedDynamicExports(
    call: CallExpression,
    sourceFile: SourceFile,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const properties = dynamicImportProperties(call, sourceFile);
    return [
        ...sourceFile
            .getExportSymbols()
            .filter(function (symbol) {
                return properties === undefined || properties.has(symbol.getName());
            })
            .flatMap(function (symbol) {
                return symbolTargets(symbol, declarationIndex);
            }),
        ...sourceFile.getExportDeclarations().flatMap(function (declaration) {
            return reExportTargets(declaration, declarationIndex);
        })
    ];
}

function dynamicImportSource(
    call: CallExpression,
    declarationIndex: IdentifierTargetIndex
): SourceFile | undefined {
    if (call.getExpression().getKind() !== SyntaxKind.ImportKeyword) {
        return undefined;
    }
    const [ argument ] = call.getArguments();
    if (!TypeScriptMorphNode.isStringLiteral(argument)) {
        return undefined;
    }
    const importer = declarationIndex.boundFileByParsedPath.get(call.getSourceFile().getFilePath());
    const reference = importer?.referencesBySpecifier.get(argument.getLiteralValue());
    if (reference?.type !== 'local-code') {
        return undefined;
    }
    return call.getProject().getSourceFiles().find(function (candidate) {
        return declarationIndex.boundFileByParsedPath.get(candidate.getFilePath())?.targetFilePath ===
            reference.targetFilePath;
    });
}

export function dynamicImportTargets(
    call: CallExpression,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const sourceFile = dynamicImportSource(call, declarationIndex);
    return sourceFile === undefined ? [] : observedDynamicExports(call, sourceFile, declarationIndex);
}
