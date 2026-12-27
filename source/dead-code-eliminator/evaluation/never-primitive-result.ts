import { isIncludedIn } from 'remeda';
import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ArrowFunction,
    type CallExpression,
    type Expression,
    type FunctionDeclaration,
    type FunctionExpression,
    type Node as TypeScriptMorphNodeType,
    type SourceFile
} from 'ts-morph';
import { bindingValueIsStable } from '../binding-stability.ts';
import { unwrapExpression } from '../expression-unwrapping.ts';
import { resolveImportedExpressionPropertyPath } from '../imported-expression-origin.ts';
import { constantInitializer } from './constant-binding.ts';
import { declarationOf } from './evaluation-context.ts';
import { evaluationEnvironmentOf } from './evaluation-environment.ts';
import { isPackageSource, packageExportBinding, type PackageBinding } from './package-export.ts';
import { resolveModuleOnce } from './package-resolution.ts';

type ReturningFunction = ArrowFunction | FunctionDeclaration | FunctionExpression;
type CallProof = (call: CallExpression) => boolean;

const knownResults = new WeakMap<ReturningFunction, boolean>();

function declaredFunction(declaration: FunctionDeclaration): ReturningFunction | undefined {
    return bindingValueIsStable(declaration.getNameNodeOrThrow()) ? declaration : undefined;
}

function boundFunction(binding: TypeScriptMorphNodeType | undefined): ReturningFunction | undefined {
    if (TypeScriptMorphNode.isFunctionDeclaration(binding)) {
        return declaredFunction(binding);
    }
    const initializer = TypeScriptMorphNode.isVariableDeclaration(binding) ? constantInitializer(binding) : undefined;
    return TypeScriptMorphNode.isArrowFunction(initializer) || TypeScriptMorphNode.isFunctionExpression(initializer)
        ? initializer
        : undefined;
}

function exportedBinding(source: SourceFile, names: readonly string[]): PackageBinding | undefined {
    return names.reduce<PackageBinding | undefined>(function (binding, name) {
        return TypeScriptMorphNode.isSourceFile(binding) ? packageExportBinding(binding, name) : undefined;
    }, source);
}

function importedFunction(callee: Expression): ReturningFunction | undefined {
    const origin = resolveImportedExpressionPropertyPath(callee);
    if (origin === undefined) {
        return undefined;
    }
    const importer = callee.getSourceFile();
    const source = resolveModuleOnce(evaluationEnvironmentOf(importer).resolveRuntimeModule, origin.from, importer);
    return source !== undefined && isPackageSource(source)
        ? boundFunction(exportedBinding(source, origin.path))
        : undefined;
}

function calledFunction(call: CallExpression): ReturningFunction | undefined {
    const callee = unwrapExpression(call.getExpression());
    const isLocalPackageCall = TypeScriptMorphNode.isIdentifier(callee) && isPackageSource(callee.getSourceFile());
    return importedFunction(callee) ?? (isLocalPackageCall ? boundFunction(declarationOf(callee)) : undefined);
}

function createsObject(expression: Expression): boolean {
    return isIncludedIn(expression.getKind(), [
        SyntaxKind.NewExpression,
        SyntaxKind.ObjectLiteralExpression,
        SyntaxKind.ArrayLiteralExpression,
        SyntaxKind.FunctionExpression,
        SyntaxKind.ArrowFunction,
        SyntaxKind.ClassExpression,
        SyntaxKind.RegularExpressionLiteral
    ]);
}

function expressionNeverPrimitive(expression: Expression, provesCall: CallProof): boolean {
    const unwrapped = unwrapExpression(expression);
    if (TypeScriptMorphNode.isConditionalExpression(unwrapped)) {
        return expressionNeverPrimitive(unwrapped.getWhenTrue(), provesCall) &&
            expressionNeverPrimitive(unwrapped.getWhenFalse(), provesCall);
    }
    return createsObject(unwrapped) || TypeScriptMorphNode.isCallExpression(unwrapped) && provesCall(unwrapped);
}

function returnsOwnValues(declaration: ReturningFunction, provesCall: CallProof): boolean {
    return declaration.getDescendantsOfKind(SyntaxKind.ReturnStatement).every(function (statement) {
        const returned = statement.getExpression();
        const isOwnReturn = statement.getFirstAncestor(TypeScriptMorphNode.isFunctionLikeDeclaration) === declaration;
        return !isOwnReturn || returned !== undefined && expressionNeverPrimitive(returned, provesCall);
    });
}

function bodyNeverReturnsPrimitive(declaration: ReturningFunction, provesCall: CallProof): boolean {
    const body = declaration.getBody();
    if (TypeScriptMorphNode.isExpression(body)) {
        return expressionNeverPrimitive(body, provesCall);
    }
    const last = declaration.getStatements().at(-1);
    const cannotFallThrough = TypeScriptMorphNode.isReturnStatement(last) || TypeScriptMorphNode.isThrowStatement(last);
    return cannotFallThrough && returnsOwnValues(declaration, provesCall);
}

function wrapsItsResult(declaration: ReturningFunction): boolean {
    return TypeScriptMorphNode.isArrowFunction(declaration)
        ? declaration.isAsync()
        : declaration.isAsync() || declaration.isGenerator();
}

function recordFunctionProof(declaration: ReturningFunction, provesCall: CallProof): boolean {
    knownResults.set(declaration, false);
    const result = wrapsItsResult(declaration) || bodyNeverReturnsPrimitive(declaration, provesCall);
    knownResults.set(declaration, result);
    return result;
}

function functionNeverReturnsPrimitive(declaration: ReturningFunction, provesCall: CallProof): boolean {
    return knownResults.get(declaration) ?? recordFunctionProof(declaration, provesCall);
}

export function callNeverReturnsPrimitive(call: CallExpression): boolean {
    const declaration = calledFunction(call);
    return declaration !== undefined && functionNeverReturnsPrimitive(declaration, callNeverReturnsPrimitive);
}
