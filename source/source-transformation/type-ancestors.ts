import { Node as TypeScriptMorphNode, type ts } from 'ts-morph';
import { createSyntaxAnalysis, type SyntaxAnalysisResults } from './syntax-analysis.ts';

type TypeAncestry = WeakMap<ts.Node, boolean>;
type ReadParent = (node: TypeScriptMorphNode) => TypeScriptMorphNode | undefined;

function rememberAncestry(results: TypeAncestry, pending: readonly ts.Node[], inTypePosition: boolean): boolean {
    for (const ancestor of pending) {
        results.set(ancestor, inTypePosition);
    }
    return inTypePosition;
}

function readTypeAncestry(node: TypeScriptMorphNode, parentFor: ReadParent, results: TypeAncestry): boolean {
    const pending = [ node.compilerNode ];
    for (let parent = parentFor(node); parent !== undefined; parent = parentFor(parent)) {
        const parentNode = parent.compilerNode;
        const ancestry = TypeScriptMorphNode.isTypeNode(parent) || results.get(parentNode);
        if (ancestry !== undefined) {
            return rememberAncestry(results, pending, ancestry);
        }
        pending.push(parentNode);
    }
    return rememberAncestry(results, pending, false);
}

export function createTypeAncestorAnalysis(
    parentFor: ReadParent,
    results: TypeAncestry
): (node: TypeScriptMorphNode) => boolean {
    return function (node) {
        return results.get(node.compilerNode) ?? readTypeAncestry(node, parentFor, results);
    };
}

const typeAncestryResults: SyntaxAnalysisResults<TypeAncestry> = new WeakMap();

function createTypeAncestry(): TypeAncestry {
    return new WeakMap();
}

function readParent(node: TypeScriptMorphNode): TypeScriptMorphNode | undefined {
    return node.getParent();
}

export function hasTypeAncestor(node: TypeScriptMorphNode): boolean {
    const results = createSyntaxAnalysis(createTypeAncestry, typeAncestryResults)(node.getSourceFile());
    return createTypeAncestorAnalysis(readParent, results)(node);
}
