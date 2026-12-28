import type { Node as TypeScriptMorphNode } from 'ts-morph';
import { createSyntaxAnalysis } from './syntax-analysis.ts';
import { createTypeAncestorAnalysis } from './type-ancestors.ts';

function readParent(node: TypeScriptMorphNode): TypeScriptMorphNode | undefined {
    return node.getParent();
}

const readTypeAncestorAnalysis = createSyntaxAnalysis(function () {
    return createTypeAncestorAnalysis(readParent, new WeakMap());
});

export function hasTypeAncestor(node: TypeScriptMorphNode): boolean {
    return readTypeAncestorAnalysis(node.getSourceFile())(node);
}
