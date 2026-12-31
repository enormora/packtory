import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type CallExpression,
    type Identifier,
    type Node as TypeScriptMorphNodeType,
    type ParameterDeclaration
} from 'ts-morph';
import { symbolDeclarations } from './symbol-declarations.ts';
import { isImportingFunction, type ImportingFunction } from './importing-function.ts';

function referencesDeclaration(identifier: Readonly<Identifier>, declaration: TypeScriptMorphNodeType): boolean {
    return symbolDeclarations(identifier.getSymbol()).includes(declaration);
}

function dynamicImportUsesParameter(
    callExpression: Readonly<CallExpression>,
    parameter: ParameterDeclaration
): boolean {
    if (callExpression.getExpression().getKind() !== SyntaxKind.ImportKeyword) {
        return false;
    }

    const [ firstArgument ] = callExpression.getArguments();
    const importArgument = firstArgument === undefined ? undefined : firstArgument.asKind(SyntaxKind.Identifier);
    return importArgument !== undefined && referencesDeclaration(importArgument, parameter);
}

function enclosingImportingFunction(node: TypeScriptMorphNodeType): ImportingFunction | undefined {
    return node.getFirstAncestor(isImportingFunction);
}

function isReturnedFromFunction(expression: TypeScriptMorphNodeType, importingFunction: ImportingFunction): boolean {
    const parent = expression.getParent();
    if (TypeScriptMorphNode.isReturnStatement(parent)) {
        return enclosingImportingFunction(parent) === importingFunction;
    }

    return TypeScriptMorphNode.isArrowFunction(importingFunction) && importingFunction.getBody() === expression;
}

function returnedImportExpression(callExpression: CallExpression): TypeScriptMorphNodeType {
    const parent = callExpression.getParent();
    return TypeScriptMorphNode.isAwaitExpression(parent) ? parent : callExpression;
}

export function functionReturnsImportedArgument(
    importingFunction: ImportingFunction,
    importArgumentIndex: number
): boolean {
    return importingFunction.getParameters().some(function (parameter, parameterIndex) {
        return parameterIndex === importArgumentIndex &&
            importingFunction
                .getDescendantsOfKind(SyntaxKind.CallExpression)
                .some(function (callExpression) {
                    const returnedExpression = returnedImportExpression(callExpression);
                    return dynamicImportUsesParameter(callExpression, parameter) &&
                        isReturnedFromFunction(returnedExpression, importingFunction);
                });
    });
}

export function functionListImportsArgument(
    importingFunctions: readonly ImportingFunction[],
    importArgumentIndex: number
): boolean {
    for (const importingFunction of importingFunctions) {
        if (functionReturnsImportedArgument(importingFunction, importArgumentIndex)) {
            return true;
        }
    }

    return false;
}
