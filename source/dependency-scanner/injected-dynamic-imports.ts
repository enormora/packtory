import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ArrowFunction,
    type CallExpression,
    type FunctionDeclaration,
    type FunctionExpression,
    type Identifier,
    type MethodDeclaration,
    type Node as TypeScriptMorphNodeType,
    type ObjectLiteralElementLike,
    type ObjectLiteralExpression,
    type ParameterDeclaration,
    type SourceFile,
    type StringLiteral,
    type Symbol as TypeScriptMorphSymbol
} from 'ts-morph';
import { bindingReferenceTargets } from '../dead-code-eliminator/reference-target.ts';

type ImportingFunction = ArrowFunction | FunctionDeclaration | FunctionExpression | MethodDeclaration;

type ParameterInjectedImportCall = {
    readonly functionDeclaration: FunctionDeclaration;
    readonly importArgumentIndex: number;
    readonly injectedParameterIndex: number;
    readonly literal: StringLiteral;
};

type PropertyInjectedImportCall = {
    readonly containerParameterIndex: number;
    readonly functionDeclaration: FunctionDeclaration;
    readonly importArgumentIndex: number;
    readonly literal: StringLiteral;
    readonly propertyName: string;
};

type InjectedImportCall = ParameterInjectedImportCall | PropertyInjectedImportCall;

type FunctionParameterTarget = {
    readonly functionDeclaration: FunctionDeclaration;
    readonly parameterIndex: number;
};

type StringLiteralArgument = {
    readonly argumentIndex: number;
    readonly literal: StringLiteral;
};

function symbolDeclarations(symbol: TypeScriptMorphSymbol | undefined): readonly TypeScriptMorphNodeType[] {
    if (symbol === undefined) {
        return [];
    }

    const targetSymbol = symbol.getAliasedSymbol() ?? symbol;
    return targetSymbol.getDeclarations();
}

function referencesDeclaration(identifier: Readonly<Identifier>, declaration: TypeScriptMorphNodeType): boolean {
    return symbolDeclarations(identifier.getSymbol()).includes(declaration);
}

function parameterHasName(parameter: ParameterDeclaration, name: string): boolean {
    return parameter.getNameNode().asKind(SyntaxKind.Identifier)?.compilerNode.text === name;
}

function hasEnclosingFunctionParameter(identifier: Readonly<Identifier>): boolean {
    return identifier.getAncestors().some(function (ancestor) {
        return TypeScriptMorphNode.isFunctionDeclaration(ancestor) &&
            ancestor.getParameters().some(function (parameter) {
                return parameterHasName(parameter, identifier.compilerNode.text);
            });
    });
}

function parameterForIdentifier(identifier: Readonly<Identifier>): ParameterDeclaration | undefined {
    return hasEnclosingFunctionParameter(identifier)
        ? symbolDeclarations(identifier.getSymbol()).find(TypeScriptMorphNode.isParameterDeclaration)
        : undefined;
}

function functionParameterTarget(parameter: ParameterDeclaration): FunctionParameterTarget | undefined {
    const parent = parameter.getParent();
    if (!TypeScriptMorphNode.isFunctionDeclaration(parent)) {
        return undefined;
    }

    return {
        functionDeclaration: parent,
        parameterIndex: parent.getParameters().indexOf(parameter)
    };
}

function isStringLiteralArgument(argument: StringLiteralArgument | undefined): argument is StringLiteralArgument {
    return argument !== undefined;
}

function stringLiteralArguments(callExpression: Readonly<CallExpression>): readonly StringLiteralArgument[] {
    return callExpression
        .getArguments()
        .map(function (argument, argumentIndex): StringLiteralArgument | undefined {
            const literal = argument.asKind(SyntaxKind.StringLiteral);
            return literal === undefined ? undefined : { argumentIndex, literal };
        })
        .filter(isStringLiteralArgument);
}

function collectParameterInjectedImportCalls(
    callExpression: Readonly<CallExpression>,
    literalArguments: readonly StringLiteralArgument[]
): readonly InjectedImportCall[] {
    const callee = callExpression.getExpression().asKind(SyntaxKind.Identifier);
    if (callee === undefined) {
        return [];
    }

    const parameter = parameterForIdentifier(callee);
    const target = parameter === undefined ? undefined : functionParameterTarget(parameter);
    if (target === undefined) {
        return [];
    }

    return literalArguments.map(function (literalArgument) {
        return {
            functionDeclaration: target.functionDeclaration,
            injectedParameterIndex: target.parameterIndex,
            importArgumentIndex: literalArgument.argumentIndex,
            literal: literalArgument.literal
        };
    });
}

function collectPropertyInjectedImportCalls(
    callExpression: Readonly<CallExpression>,
    literalArguments: readonly StringLiteralArgument[]
): readonly InjectedImportCall[] {
    const callee = callExpression.getExpression().asKind(SyntaxKind.PropertyAccessExpression);
    if (callee === undefined) {
        return [];
    }

    const containerIdentifier = callee.getExpression().asKind(SyntaxKind.Identifier);
    const parameter = containerIdentifier === undefined
        ? undefined
        : parameterForIdentifier(containerIdentifier);
    const target = parameter === undefined ? undefined : functionParameterTarget(parameter);
    if (target === undefined) {
        return [];
    }

    return literalArguments.map(function (literalArgument) {
        return {
            containerParameterIndex: target.parameterIndex,
            functionDeclaration: target.functionDeclaration,
            importArgumentIndex: literalArgument.argumentIndex,
            literal: literalArgument.literal,
            propertyName: callee.getName()
        };
    });
}

function collectInjectedImportCalls(callExpression: Readonly<CallExpression>): readonly InjectedImportCall[] {
    const literalArguments = stringLiteralArguments(callExpression);
    if (literalArguments.length === 0) {
        return [];
    }
    return [
        ...collectParameterInjectedImportCalls(callExpression, literalArguments),
        ...collectPropertyInjectedImportCalls(callExpression, literalArguments)
    ];
}

function callTargetsFunctionDeclaration(
    callExpression: Readonly<CallExpression>,
    functionDeclaration: FunctionDeclaration
): boolean {
    return symbolDeclarations(callExpression.getExpression().getSymbol()).includes(functionDeclaration);
}

function objectLiteralArgument(
    callExpression: Readonly<CallExpression>,
    parameterIndex: number
): ObjectLiteralExpression | undefined {
    const argument = callExpression.getArguments()[parameterIndex];
    return argument === undefined ? undefined : argument.asKind(SyntaxKind.ObjectLiteralExpression);
}

function directFunctionInitializer(initializer: TypeScriptMorphNodeType): readonly ImportingFunction[] {
    const arrowFunction = initializer.asKind(SyntaxKind.ArrowFunction);
    if (arrowFunction !== undefined) {
        return [ arrowFunction ];
    }

    const functionExpression = initializer.asKind(SyntaxKind.FunctionExpression);
    return functionExpression === undefined ? [] : [ functionExpression ];
}

function importingFunctionsForSymbol(symbol: TypeScriptMorphSymbol | undefined): readonly ImportingFunction[] {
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

function importingFunctionsForValue(value: TypeScriptMorphNodeType): readonly ImportingFunction[] {
    if (TypeScriptMorphNode.isArrowFunction(value) || TypeScriptMorphNode.isFunctionExpression(value)) {
        return [ value ];
    }

    const identifier = value.asKind(SyntaxKind.Identifier);
    return identifier === undefined ? [] : importingFunctionsForSymbol(identifier.getSymbol());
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

function isImportingFunction(node: TypeScriptMorphNodeType): node is ImportingFunction {
    return TypeScriptMorphNode.isArrowFunction(node) ||
        TypeScriptMorphNode.isFunctionDeclaration(node) ||
        TypeScriptMorphNode.isFunctionExpression(node) ||
        TypeScriptMorphNode.isMethodDeclaration(node);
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

function functionReturnsImportedArgument(importingFunction: ImportingFunction, importArgumentIndex: number): boolean {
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

function expressionImportsArgument(
    expression: TypeScriptMorphNodeType | undefined,
    importArgumentIndex: number
): boolean {
    if (expression === undefined) {
        return false;
    }

    return importingFunctionsForValue(expression).some(function (importingFunction) {
        return functionReturnsImportedArgument(importingFunction, importArgumentIndex);
    });
}

function functionListImportsArgument(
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

function shorthandPropertyImportsArgument(
    property: ObjectLiteralElementLike,
    propertyName: string,
    importArgumentIndex: number
): boolean {
    const shorthand = property.asKind(SyntaxKind.ShorthandPropertyAssignment);
    if (shorthand?.getNameNode().getText() !== propertyName) {
        return false;
    }

    return functionListImportsArgument(
        importingFunctionsForSymbol(shorthand.getValueSymbol()),
        importArgumentIndex
    );
}

function isParameterInjectedImportCall(
    input: Readonly<InjectedImportCall>
): input is Readonly<ParameterInjectedImportCall> {
    return Object.hasOwn(input, 'injectedParameterIndex');
}

function objectLiteralPropertyImportsArgument(
    objectLiteral: Readonly<ObjectLiteralExpression>,
    propertyName: string,
    importArgumentIndex: number
): boolean {
    return objectLiteral.getProperties().some(function (property) {
        if (TypeScriptMorphNode.isMethodDeclaration(property)) {
            return property.getName() === propertyName &&
                functionReturnsImportedArgument(property, importArgumentIndex);
        }
        if (TypeScriptMorphNode.isPropertyAssignment(property)) {
            return property.getName() === propertyName &&
                expressionImportsArgument(property.getInitializer(), importArgumentIndex);
        }
        return shorthandPropertyImportsArgument(property, propertyName, importArgumentIndex);
    });
}

function callSiteImportsArgument(
    callExpression: Readonly<CallExpression>,
    input: Readonly<InjectedImportCall>
): boolean {
    if (!callTargetsFunctionDeclaration(callExpression, input.functionDeclaration)) {
        return false;
    }

    if (isParameterInjectedImportCall(input)) {
        return expressionImportsArgument(
            callExpression.getArguments()[input.injectedParameterIndex],
            input.importArgumentIndex
        );
    }

    const objectLiteral = objectLiteralArgument(callExpression, input.containerParameterIndex);
    return objectLiteral !== undefined &&
        objectLiteralPropertyImportsArgument(objectLiteral, input.propertyName, input.importArgumentIndex);
}

function projectHasImportingCallSite(input: Readonly<InjectedImportCall>): boolean {
    return bindingReferenceTargets(input.functionDeclaration).some(function (reference) {
        const containingCall = reference.asKind(SyntaxKind.CallExpression) ??
            reference.getFirstAncestorByKind(SyntaxKind.CallExpression);
        const calls = containingCall === undefined
            ? reference.getDescendantsOfKind(SyntaxKind.CallExpression)
            : [ containingCall ];
        return calls.some(function (callExpression) {
            return callSiteImportsArgument(callExpression, input);
        });
    });
}

export function getInjectedDynamicImportLiterals(sourceFile: Readonly<SourceFile>): readonly StringLiteral[] {
    const literals: StringLiteral[] = [];
    for (const callExpression of sourceFile.getDescendantsOfKind(SyntaxKind.CallExpression)) {
        for (const importCall of collectInjectedImportCalls(callExpression)) {
            if (projectHasImportingCallSite(importCall)) {
                literals.push(importCall.literal);
            }
        }
    }

    return literals;
}
