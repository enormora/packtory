import {
    Node as TypeScriptMorphNode,
    type Node as TypeScriptMorphNodeType,
    type SourceFile
} from 'ts-morph';
import { readSyntaxAnalysis, type SyntaxAnalysisResults } from '../../source-transformation/syntax-analysis.ts';
import { hasDynamicScope } from '../dynamic-scope.ts';
import type { GlobalPath } from './global-path.ts';
import type { IntrinsicIntegrity } from './evaluation-environment.ts';
import { assignedTarget } from './assigned-target.ts';
import { writtenPaths, type WrittenPaths } from './written-target-path.ts';
import { wholeGlobalScope, callWrittenPaths } from './reflective-write.ts';

function patchedPathsAt(node: TypeScriptMorphNodeType): WrittenPaths {
    if (TypeScriptMorphNode.isCallExpression(node) || TypeScriptMorphNode.isNewExpression(node)) {
        return callWrittenPaths(node);
    }
    return writtenPaths(assignedTarget(node));
}

function scanSource(source: SourceFile): readonly GlobalPath[] {
    if (hasDynamicScope(source)) {
        return [ wholeGlobalScope() ];
    }
    return source.forEachDescendantAsArray().flatMap(function (node) {
        return Array.from(patchedPathsAt(node));
    });
}

const patchedGlobalPathsResults: SyntaxAnalysisResults<readonly GlobalPath[]> = new WeakMap();

export function patchedGlobalPaths(source: SourceFile): readonly GlobalPath[] {
    return readSyntaxAnalysis(source, scanSource, patchedGlobalPathsResults);
}

function isPrefixOf(prefix: GlobalPath, path: GlobalPath): boolean {
    return prefix.length <= path.length && prefix.every(function (segment, index) {
        return path[index] === segment;
    });
}

function isInsideFunction(node: TypeScriptMorphNodeType): boolean {
    return node.getFirstAncestor(function (ancestor) {
        return TypeScriptMorphNode.isFunctionLikeDeclaration(ancestor) || TypeScriptMorphNode
            .isArrowFunction(ancestor) ||
            TypeScriptMorphNode.isFunctionExpression(ancestor);
    }) !== undefined;
}

function scanFunctionBodies(source: SourceFile): readonly GlobalPath[] {
    if (hasDynamicScope(source)) {
        return [ wholeGlobalScope() ];
    }
    return source.forEachDescendantAsArray().filter(isInsideFunction).flatMap(function (node) {
        return Array.from(patchedPathsAt(node));
    });
}

const patchedGlobalPathsInFunctionsResults: SyntaxAnalysisResults<readonly GlobalPath[]> = new WeakMap();

export function patchedGlobalPathsInFunctions(source: SourceFile): readonly GlobalPath[] {
    return readSyntaxAnalysis(source, scanFunctionBodies, patchedGlobalPathsInFunctionsResults);
}

export function scanIntrinsicIntegrity(sources: readonly SourceFile[]): IntrinsicIntegrity {
    const patched = sources.flatMap(patchedGlobalPaths);
    return {
        isIntact(path) {
            return patched.every(function (patchedPath) {
                return !isPrefixOf(patchedPath, path);
            });
        },
        holdsOnlyBuiltInMembers(path) {
            return patched.every(function (patchedPath) {
                return !isPrefixOf(patchedPath, path) && !isPrefixOf(path, patchedPath);
            });
        }
    };
}
