import { Node as TypeScriptMorphNode } from 'ts-morph';
import { isTypeOnlyImport } from '../import-binding.ts';
import { symbolTargets, type IdentifierTargetIndex, type SymbolReference } from './declaration-targets.ts';

export function namespaceExportTargets(
    symbol: SymbolReference,
    declarationIndex: IdentifierTargetIndex
): readonly string[] {
    const declarations = symbol.getDeclarations();
    const graph = declarationIndex.exportGraph;
    const usesRuntimeGraph = graph !== undefined && declarations.every(function (declaration) {
        return graph.owns(declaration.getSourceFile()) && !isTypeOnlyImport(declaration);
    });
    if (usesRuntimeGraph) {
        return declarations.flatMap(graph.namespaceBindingTargets);
    }
    if (!declarations.some(TypeScriptMorphNode.isNamespaceImport)) {
        return [];
    }
    return symbol.getAliasedSymbolOrThrow().getExports().flatMap(function (exported) {
        return symbolTargets(exported, declarationIndex);
    });
}
