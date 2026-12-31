import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ArrowFunction,
    type FunctionDeclaration,
    type FunctionExpression,
    type MethodDeclaration,
    type Node as TypeScriptMorphNodeType,
    type Symbol as TypeScriptMorphSymbol
} from 'ts-morph';
import { symbolDeclarations } from './symbol-declarations.ts';

export type ImportingFunction = ArrowFunction | FunctionDeclaration | FunctionExpression | MethodDeclaration;

function directFunctionInitializer(initializer: TypeScriptMorphNodeType): readonly ImportingFunction[] {
    const arrowFunction = initializer.asKind(SyntaxKind.ArrowFunction);
    if (arrowFunction !== undefined) {
        return [ arrowFunction ];
    }

    const functionExpression = initializer.asKind(SyntaxKind.FunctionExpression);
    return functionExpression === undefined ? [] : [ functionExpression ];
}

export function importingFunctionsForSymbol(symbol: TypeScriptMorphSymbol | undefined): readonly ImportingFunction[] {
    return symbolDeclarations(symbol).flatMap(function (declaration) {
        if (TypeScriptMorphNode.isFunctionDeclaration(declaration)) {
            return [ declaration ];
        }

        const initializer = declaration
            .asKind(SyntaxKind.VariableDeclaration)
            ?.getInitializer();
        if (initializer === undefined) {
            return [];
        }

        return directFunctionInitializer(initializer);
    });
}

export function importingFunctionsForValue(value: TypeScriptMorphNodeType): readonly ImportingFunction[] {
    if (TypeScriptMorphNode.isArrowFunction(value) || TypeScriptMorphNode.isFunctionExpression(value)) {
        return [ value ];
    }

    const identifier = value.asKind(SyntaxKind.Identifier);
    return identifier === undefined ? [] : importingFunctionsForSymbol(identifier.getSymbol());
}

export function isImportingFunction(node: TypeScriptMorphNodeType): node is ImportingFunction {
    return TypeScriptMorphNode.isArrowFunction(node) ||
        TypeScriptMorphNode.isFunctionDeclaration(node) ||
        TypeScriptMorphNode.isFunctionExpression(node) ||
        TypeScriptMorphNode.isMethodDeclaration(node);
}
