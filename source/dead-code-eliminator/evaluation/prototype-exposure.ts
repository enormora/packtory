import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Expression,
    type Node as TypeScriptMorphNodeType,
    type SourceFile
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { constDeclarationOf } from './const-declaration.ts';
import { resolvesToGlobal } from './global-reference.ts';
import { isPackageSource } from './package-export.ts';
import { packageRootOf } from './package-module-graph.ts';
import { createReachability } from './state-root-reachability.ts';

function isWriteTarget(access: TypeScriptMorphNodeType): boolean {
    const parent = access.getParent();
    return TypeScriptMorphNode.isBinaryExpression(parent) && parent.getLeft() === access &&
        parent.getOperatorToken().getKind() === SyntaxKind.EqualsToken;
}

function isConstructorRead(node: Expression | undefined): boolean {
    const read = unwrapExpression(node);
    return TypeScriptMorphNode.isPropertyAccessExpression(read) && read.getName() === 'constructor';
}

function isInstanceConstructor(receiver: Expression): boolean {
    return isConstructorRead(receiver) || isConstructorRead(constDeclarationOf(receiver)?.getInitializer());
}

function exposesPrototypeThrough(receiver: Expression): boolean {
    const isBuiltIn = TypeScriptMorphNode.isIdentifier(receiver) && resolvesToGlobal(receiver);
    return !isBuiltIn && !isInstanceConstructor(receiver);
}

function exposesPrototype(node: TypeScriptMorphNodeType): boolean {
    if (TypeScriptMorphNode.isPropertyAccessExpression(node)) {
        return node.getName() === 'prototype' && !isWriteTarget(node) && exposesPrototypeThrough(node.getExpression());
    }
    return TypeScriptMorphNode.isStringLiteral(node) && node.getLiteralValue() === 'prototype';
}

function scannedSources(scope: TypeScriptMorphNodeType): readonly SourceFile[] {
    const root = packageRootOf(scope.getSourceFile());
    return scope.getProject().getSourceFiles().filter(function (source) {
        return !source.isDeclarationFile() && (!isPackageSource(source) || packageRootOf(source) === root);
    });
}

function exposesPackagePrototype(
    node: TypeScriptMorphNodeType,
    source: SourceFile,
    reachesPackage: (node: TypeScriptMorphNodeType) => boolean
): boolean {
    const exposure = TypeScriptMorphNode.isStringLiteral(node) ? node.getParentOrThrow() : node;
    return exposesPrototype(node) && (isPackageSource(source) || reachesPackage(exposure));
}

function scanPrototypeExposures(scope: TypeScriptMorphNodeType): readonly TypeScriptMorphNodeType[] {
    const reachesPackage = createReachability(packageRootOf(scope.getSourceFile()));
    return scannedSources(scope).flatMap(function (source) {
        return source.getDescendants().filter(function (node) {
            return exposesPackagePrototype(node, source, reachesPackage);
        });
    });
}

const prototypeExposures = new WeakMap<
    TypeScriptMorphNodeType,
    { readonly nodes: readonly TypeScriptMorphNodeType[]; }
>();

function packagePrototypeExposures(scope: TypeScriptMorphNodeType): readonly TypeScriptMorphNodeType[] {
    const known = prototypeExposures.get(scope) ?? { nodes: scanPrototypeExposures(scope) };
    prototypeExposures.set(scope, known);
    return known.nodes;
}

export function prototypesStayPrivate(scopes: readonly TypeScriptMorphNodeType[]): boolean {
    return scopes.length > 0 && scopes.every(function (scope) {
        return packagePrototypeExposures(scope).every(function (node) {
            const ancestors = node.getAncestors();
            return scopes.some(function (filling) {
                return ancestors.includes(filling);
            });
        });
    });
}
