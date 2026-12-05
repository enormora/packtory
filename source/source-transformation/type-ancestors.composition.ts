import type { Node as TypeScriptMorphNode } from 'ts-morph';
import { createSyntaxAnalysis, type SyntaxAnalysisResults } from './syntax-analysis.ts';
import { createTypeAncestorAnalysis } from './type-ancestors.ts';

const typeAncestryResults: SyntaxAnalysisResults<ReturnType<typeof createTypeAncestorAnalysis>> = new WeakMap();

function readParent(node: TypeScriptMorphNode): TypeScriptMorphNode | undefined {
    return node.getParent();
}

const analyzeTypeAncestry = createSyntaxAnalysis(function () {
    return createTypeAncestorAnalysis(readParent, new WeakMap());
}, typeAncestryResults);

export function hasTypeAncestor(node: TypeScriptMorphNode): boolean {
    return analyzeTypeAncestry(node.getSourceFile())(node);
}
