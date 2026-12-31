import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    ts,
    type CallExpression,
    type FunctionDeclaration,
    type Node as TypeScriptMorphNodeType,
    type ObjectLiteralElementLike,
    type ObjectLiteralExpression,
    type StringLiteral
} from 'ts-morph';
import { bindingReferenceTargets } from '../dead-code-eliminator/binding-references.ts';
import { symbolDeclarations } from './symbol-declarations.ts';
import { collectInjectedImportCalls, type InjectedImportCall } from './injected-import-call.ts';
import { importingFunctionsForSymbol, importingFunctionsForValue } from './importing-function.ts';
import { functionReturnsImportedArgument, functionListImportsArgument } from './returned-dynamic-import.ts';

type ResolveCallExpression = (call: Readonly<ts.CallExpression>) => CallExpression;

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
    return TypeScriptMorphNode.isObjectLiteralExpression(argument) ? argument : undefined;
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
        const containingCall = reference.getFirstAncestorByKind(SyntaxKind.CallExpression);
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
