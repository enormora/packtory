import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type CallExpression,
    type FunctionDeclaration,
    type Identifier,
    type ParameterDeclaration,
    type StringLiteral
} from 'ts-morph';
import { symbolDeclarations } from './symbol-declarations.ts';

type InjectedImportTarget = {
    readonly functionDeclaration: FunctionDeclaration;
    readonly importArgumentIndex: number;
    readonly parameterIndex: number;
    readonly literal: StringLiteral;
};

type ParameterInjectedImport = { readonly kind: 'parameter'; };

type PropertyInjectedImport = { readonly kind: 'property'; readonly propertyName: string; };

export type InjectedImportCall = InjectedImportTarget & (ParameterInjectedImport | PropertyInjectedImport);

type FunctionParameterTarget = {
    readonly functionDeclaration: FunctionDeclaration;
    readonly parameterIndex: number;
};

type StringLiteralArgument = {
    readonly argumentIndex: number;
    readonly literal: StringLiteral;
};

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

export function collectInjectedImportCalls(callExpression: Readonly<CallExpression>): readonly InjectedImportCall[] {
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
