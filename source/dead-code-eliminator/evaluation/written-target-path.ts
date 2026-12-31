import { constant } from 'remeda';
import { match } from 'ts-pattern';
import {
    Node as TypeScriptMorphNode,
    type Node as TypeScriptMorphNodeType,
    type ObjectLiteralElementLike
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { GlobalPath } from './global-path.ts';
import { pathOf } from './global-path-reading.ts';

export type WrittenPaths = Iterable<GlobalPath>;

function withoutPrototypeLink(path: GlobalPath): GlobalPath {
    return path.at(-1) === '__proto__' ? path.slice(0, -1) : path;
}

function propertyTargetOf(property: ObjectLiteralElementLike): TypeScriptMorphNodeType | undefined {
    if (TypeScriptMorphNode.isPropertyAssignment(property)) {
        return property.getInitializerOrThrow();
    }
    if (TypeScriptMorphNode.isShorthandPropertyAssignment(property)) {
        return property.getNameNode();
    }
    return TypeScriptMorphNode.isSpreadAssignment(property) ? property.getExpression() : undefined;
}

function patternPartsOf(node: TypeScriptMorphNodeType): readonly (TypeScriptMorphNodeType | undefined)[] | undefined {
    return match(node)
        .when(TypeScriptMorphNode.isArrayLiteralExpression, function (array) {
            return array.getElements();
        })
        .when(TypeScriptMorphNode.isObjectLiteralExpression, function (object) {
            return object.getProperties().map(propertyTargetOf);
        })
        .when(TypeScriptMorphNode.isSpreadElement, function (spread) {
            return [ spread.getExpression() ];
        })
        .otherwise(constant(undefined));
}

function accessesGlobalObjectByName(target: TypeScriptMorphNodeType): boolean {
    if (
        TypeScriptMorphNode.isPropertyAccessExpression(target) || TypeScriptMorphNode.isElementAccessExpression(target)
    ) {
        return accessesGlobalObjectByName(unwrapExpression(target.getExpression()));
    }
    return TypeScriptMorphNode.isIdentifier(target) &&
        [ 'global', 'self', 'window' ].includes(target.getText());
}

function* writtenPathOf(target: TypeScriptMorphNodeType): WrittenPaths {
    const path = pathOf(target);
    if (path !== undefined) {
        yield withoutPrototypeLink(path);
    } else if (accessesGlobalObjectByName(target)) {
        yield [ undefined ];
    }
}

export function* writtenPaths(target: TypeScriptMorphNodeType | undefined): WrittenPaths {
    if (target === undefined) {
        return;
    }
    const unwrapped = unwrapExpression(target);
    const parts = patternPartsOf(unwrapped);
    yield* parts === undefined ? writtenPathOf(unwrapped) : parts.flatMap(function (part) {
        return Array.from(writtenPaths(part));
    });
}
