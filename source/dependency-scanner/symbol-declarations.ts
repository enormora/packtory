import type { Node as TypeScriptMorphNodeType, Symbol as TypeScriptMorphSymbol } from 'ts-morph';

export function symbolDeclarations(symbol: TypeScriptMorphSymbol | undefined): readonly TypeScriptMorphNodeType[] {
    if (symbol === undefined) {
        return [];
    }

    const targetSymbol = symbol.getAliasedSymbol() ?? symbol;
    return targetSymbol.getDeclarations();
}
