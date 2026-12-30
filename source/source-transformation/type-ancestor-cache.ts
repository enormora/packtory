import type { Node as TypeScriptMorphNode } from 'ts-morph';
import { readSyntaxAnalysis, type SyntaxAnalysisResults } from './syntax-analysis.ts';
import { createTypeAncestorAnalysis } from './type-ancestors.ts';

function readParent(node: TypeScriptMorphNode): TypeScriptMorphNode | undefined {
    return node.getParent();
}

type AnalyzeTypeAncestor = ReturnType<typeof createTypeAncestorAnalysis>;
const typeAncestorResults: SyntaxAnalysisResults<AnalyzeTypeAncestor> = new WeakMap();

function prepareTypeAncestorAnalysis(): AnalyzeTypeAncestor {
    return createTypeAncestorAnalysis(readParent, new WeakMap());
}

export function hasTypeAncestor(node: TypeScriptMorphNode): boolean {
    return readSyntaxAnalysis(node.getSourceFile(), prepareTypeAncestorAnalysis, typeAncestorResults)(node);
}
