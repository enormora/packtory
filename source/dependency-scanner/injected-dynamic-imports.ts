import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    ts,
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
    type StringLiteral,
    type Symbol as TypeScriptMorphSymbol
} from 'ts-morph';
import { bindingReferenceTargets } from '../dead-code-eliminator/reference-target.ts';

type ImportingFunction = ArrowFunction | FunctionDeclaration | FunctionExpression | MethodDeclaration;

type InjectedImportTarget = {
    readonly functionDeclaration: FunctionDeclaration;
    readonly importArgumentIndex: number;
    readonly parameterIndex: number;
    readonly literal: StringLiteral;
};

type ParameterInjectedImport = { readonly kind: 'parameter'; };
type PropertyInjectedImport = { readonly kind: 'property'; readonly propertyName: string; };

type InjectedImportCall = InjectedImportTarget & (ParameterInjectedImport | PropertyInjectedImport);

type FunctionParameterTarget = {
    readonly functionDeclaration: FunctionDeclaration;
    readonly parameterIndex: number;
};

type StringLiteralArgument = {
    readonly argumentIndex: number;
    readonly literal: StringLiteral;
};
type ResolveCallExpression = (call: Readonly<ts.CallExpression>) => CallExpression;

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

function parameterForIdentifier(identifier: Readonly<Identifier> | undefined): ParameterDeclaration | undefined {
    return identifier !== undefined && hasEnclosingFunctionParameter(identifier)
        ? symbolDeclarations(identifier.getSymbol()).find(TypeScriptMorphNode.isParameterDeclaration)
        : undefined;
}

function functionParameterTarget(parameter: ParameterDeclaration | undefined): FunctionParameterTarget | undefined {
    if (parameter === undefined) {
        return undefined;
    }
    const parent = parameter.getParent();
    if (!TypeScriptMorphNode.isFunctionDeclaration(parent)) {
        return undefined;
    }

    return {
        functionDeclaration: parent,
        parameterIndex: parent.getParameters().indexOf(parameter)
    };
}

function stringLiteralArguments(callExpression: Readonly<CallExpression>): readonly StringLiteralArgument[] {
    const literals: StringLiteralArgument[] = [];
    for (const [ argumentIndex, literal ] of callExpression.getArguments().entries()) {
        if (TypeScriptMorphNode.isStringLiteral(literal)) {
            literals.push({ argumentIndex, literal });
        }
    }
    return literals;
}

function collectInjectedImportCalls(callExpression: Readonly<CallExpression>): readonly InjectedImportCall[] {
    const callee = callExpression.getExpression();
    const property = TypeScriptMorphNode.isPropertyAccessExpression(callee) ? callee : undefined;
    const identifier = TypeScriptMorphNode.isIdentifier(callee)
        ? callee
        : property?.getExpression().asKind(SyntaxKind.Identifier);
    const target = functionParameterTarget(parameterForIdentifier(identifier));
    if (target === undefined) {
        return [];
    }

    const access: ParameterInjectedImport | PropertyInjectedImport = property === undefined
        ? { kind: 'parameter' }
        : { kind: 'property', propertyName: property.getName() };
    return stringLiteralArguments(callExpression).map(function ({ argumentIndex, literal }) {
        return { ...target, ...access, importArgumentIndex: argumentIndex, literal };
    });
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

function expressionImportsArgument(
    expression: TypeScriptMorphNodeType | undefined,
    importArgumentIndex: number
): boolean {
    return expression !== undefined &&
        functionListImportsArgument(importingFunctionsForValue(expression), importArgumentIndex);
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

    if (input.kind === 'parameter') {
        return expressionImportsArgument(
            callExpression.getArguments()[input.parameterIndex],
            input.importArgumentIndex
        );
    }

    const objectLiteral = objectLiteralArgument(callExpression, input.parameterIndex);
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

export function getInjectedDynamicImportLiterals(
    calls: readonly Readonly<ts.CallExpression>[],
    resolveCallExpression: ResolveCallExpression
): readonly StringLiteral[] {
    const literals: StringLiteral[] = [];
    const candidates = calls.filter(function (call) {
        return call.arguments.some(ts.isStringLiteral);
    });
    for (const call of candidates) {
        const importCalls = collectInjectedImportCalls(resolveCallExpression(call));
        for (const importCall of importCalls) {
            if (projectHasImportingCallSite(importCall)) {
                literals.push(importCall.literal);
            }
        }
    }

    return literals;
}
