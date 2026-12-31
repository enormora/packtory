import {
    Node as TypeScriptMorphNode,
    type CallExpression,
    type NewExpression,
    type Node as TypeScriptMorphNodeType,
    type ObjectLiteralElementLike
} from 'ts-morph';
import { unwrapExpression } from '../expression-unwrapping.ts';
import type { GlobalPath } from './global-path.ts';
import { pathOf, keyOf } from './global-path-reading.ts';
import type { WrittenPaths } from './written-target-path.ts';

type CallArguments = readonly TypeScriptMorphNodeType[];

export function wholeGlobalScope(): GlobalPath {
    return [];
}

function literalPropertyKey(property: ObjectLiteralElementLike): string | undefined {
    if (TypeScriptMorphNode.isSpreadAssignment(property)) {
        return undefined;
    }
    const name = property.getNameNode();
    if (TypeScriptMorphNode.isComputedPropertyName(name)) {
        return keyOf(name.getExpression());
    }
    if (TypeScriptMorphNode.isStringLiteral(name) || TypeScriptMorphNode.isNumericLiteral(name)) {
        return String(name.getLiteralValue());
    }
    return TypeScriptMorphNode.isIdentifier(name) ? name.getText() : undefined;
}

function* objectLiteralKeys(source: TypeScriptMorphNodeType): Iterable<string | undefined> {
    const unwrapped = unwrapExpression(source);
    if (TypeScriptMorphNode.isObjectLiteralExpression(unwrapped)) {
        yield* unwrapped.getProperties().map(literalPropertyKey);
    }
}

function* keyedTargetWrite(callArguments: CallArguments): WrittenPaths {
    const [ target, key ] = callArguments;
    const targetPath = pathOf(target);
    if (targetPath !== undefined) {
        yield [ ...targetPath, keyOf(key) ];
    }
}

function* propertySourcesWrite(callArguments: CallArguments): WrittenPaths {
    const [ target, ...sources ] = callArguments;
    const targetPath = pathOf(target);
    if (targetPath === undefined) {
        return;
    }
    for (const source of sources) {
        for (const key of objectLiteralKeys(source)) {
            yield [ ...targetPath, key ];
        }
    }
}

function* prototypeChainWrite(callArguments: CallArguments): WrittenPaths {
    const [ target ] = callArguments;
    const targetPath = pathOf(target);
    if (targetPath !== undefined) {
        yield targetPath;
    }
}

export function* callWrittenPaths(call: CallExpression | NewExpression): WrittenPaths {
    const path = pathOf(call.getExpression());
    if (path === undefined) {
        return;
    }
    const name = path.join('.');
    if ([ 'Object.defineProperty', 'Reflect.defineProperty', 'Reflect.set', 'Reflect.deleteProperty' ].includes(name)) {
        yield* keyedTargetWrite(call.getArguments());
    } else if ([ 'Object.defineProperties', 'Object.assign' ].includes(name)) {
        yield* propertySourcesWrite(call.getArguments());
    } else if ([ 'Object.setPrototypeOf', 'Reflect.setPrototypeOf' ].includes(name)) {
        yield* prototypeChainWrite(call.getArguments());
    } else if ([ 'eval', 'Function' ].includes(name)) {
        yield wholeGlobalScope();
    }
}
