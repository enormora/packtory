import type { ExportDeclaration } from 'ts-morph';
import { visitBindingDependencies } from '../exports/binding-dependencies.ts';
import { symbolTargets, type IdentifierTargetIndex } from './declaration-targets.ts';

function compilerReExportDependencies(
    declaration: ExportDeclaration,
    declarationIndex: IdentifierTargetIndex
): readonly (ExportDeclaration | string)[] {
    const source = declaration.isNamespaceExport() ? declaration.getModuleSpecifierSourceFile() : undefined;
    if (source === undefined) {
        return [];
    }
    return [
        ...source.getExportSymbols().flatMap(function (symbol) {
            return symbol.getName() === 'default' && declaration.getNamespaceExport() === undefined
                ? []
                : symbolTargets(symbol, declarationIndex);
        }),
        ...source.getExportDeclarations()
    ];
}

export function reExportTargets(
    declaration: ExportDeclaration,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const targets = new Set<string>();
    visitBindingDependencies<ExportDeclaration | string>(declaration, {
        get(node) {
            return typeof node === 'string' ? undefined : function () {
                return declarationIndex.exportGraph?.declarationTargets(node) ??
                    compilerReExportDependencies(node, declarationIndex);
            };
        }
    }, function (node) {
        if (typeof node === 'string') {
            targets.add(node);
        }
    });
    return Array.from(targets);
}
