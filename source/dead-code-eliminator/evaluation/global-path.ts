import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type BinaryExpression,
    type ElementAccessExpression,
    type Expression,
    type Identifier,
    type PropertyAccessExpression
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { constantInitializer } from './lexical-binding.ts';
import { maximumEvaluationDepth } from './evaluation-context.ts';
import type { GlobalPath } from './evaluation-environment.ts';
import { bindingDeclarationsOf, resolvesToGlobal } from './global-reference.ts';

export type PropertyKeyEvaluator = (expression: Expression) => string | undefined;

type PathResolution = {
    readonly resolvePath: (expression: Expression, depth: number) => GlobalPath | undefined;
    readonly evaluateKey: PropertyKeyEvaluator;
};

const globalObjectNames: ReadonlySet<string | undefined> = new Set([ 'globalThis', 'global', 'self', 'window' ]);

function memberPath(base: GlobalPath | undefined, key: string | undefined): GlobalPath | undefined {
    if (base === undefined) {
        return undefined;
    }
    return base.length === 0 && globalObjectNames.has(key) ? base : [ ...base, key ];
}

function wellKnownSymbolKey(path: GlobalPath | undefined): string | undefined {
    if (path === undefined) {
        return undefined;
    }
    const [ owner, name, ...rest ] = path;
    return owner === 'Symbol' && rest.length === 0 ? `@@${String(name)}` : undefined;
}

function propertyKeyAt(expression: Expression, depth: number, resolution: PathResolution): string | undefined {
    return wellKnownSymbolKey(resolution.resolvePath(expression, depth)) ?? resolution.evaluateKey(expression);
}

function identifierPath(expression: Identifier, depth: number, resolution: PathResolution): GlobalPath | undefined {
    const declarations = bindingDeclarationsOf(expression);
    if (resolvesToGlobal(expression, declarations)) {
        return memberPath([], expression.getText());
    }
    const [ declaration ] = declarations;
    const initializer = TypeScriptMorphNode.isVariableDeclaration(declaration)
        ? constantInitializer(declaration)
        : undefined;
    return initializer === undefined ? undefined : resolution.resolvePath(initializer, depth);
}

function propertyAccessPath(
    access: PropertyAccessExpression,
    depth: number,
    resolution: PathResolution
): GlobalPath | undefined {
    return memberPath(resolution.resolvePath(access.getExpression(), depth), access.getName());
}

function elementAccessPath(
    access: ElementAccessExpression,
    depth: number,
    resolution: PathResolution
): GlobalPath | undefined {
    return memberPath(
        resolution.resolvePath(access.getExpression(), depth),
        propertyKeyAt(access.getArgumentExpressionOrThrow(), depth, resolution)
    );
}

function sequenceResultPath(
    binary: BinaryExpression,
    depth: number,
    resolution: PathResolution
): GlobalPath | undefined {
    return binary.getOperatorToken().getKind() === SyntaxKind.CommaToken
        ? resolution.resolvePath(binary.getRight(), depth)
        : undefined;
}

function resolvePath(expression: Expression, depth: number, resolution: PathResolution): GlobalPath | undefined {
    if (TypeScriptMorphNode.isIdentifier(expression)) {
        return identifierPath(expression, depth, resolution);
    }
    if (TypeScriptMorphNode.isPropertyAccessExpression(expression)) {
        return propertyAccessPath(expression, depth, resolution);
    }
    if (TypeScriptMorphNode.isElementAccessExpression(expression)) {
        return elementAccessPath(expression, depth, resolution);
    }
    return TypeScriptMorphNode.isBinaryExpression(expression)
        ? sequenceResultPath(expression, depth, resolution)
        : undefined;
}

function createPathResolution(evaluateKey: PropertyKeyEvaluator): PathResolution {
    const resolution: PathResolution = {
        evaluateKey,
        resolvePath(expression, depth) {
            if (depth > maximumEvaluationDepth) {
                return undefined;
            }
            const unwrapped = unwrapExpression(expression);
            return resolvePath(unwrapped, depth + 1, resolution);
        }
    };
    return resolution;
}

export function globalPathOf(expression: Expression, evaluateKey: PropertyKeyEvaluator): GlobalPath | undefined {
    return createPathResolution(evaluateKey).resolvePath(expression, 0);
}

export function globalPropertyKeyOf(expression: Expression, evaluateKey: PropertyKeyEvaluator): string | undefined {
    return propertyKeyAt(expression, 0, createPathResolution(evaluateKey));
}
