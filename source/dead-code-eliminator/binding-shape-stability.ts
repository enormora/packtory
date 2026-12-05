import { Node as TypeScriptMorphNode, type Expression, type Identifier } from 'ts-morph';
import { unwrapExpression } from './expression-unwrapping.ts';
import { hasDynamicScope } from './dynamic-scope.ts';
import { builderCallIsPure, type BuilderFunction } from './liveness/builder-return.ts';
import {
    bindingReferenceTargets,
    referenceAliasName,
    referenceDeclaresBinding,
    referenceIsModuleBinding
} from './reference-target.ts';

type ReferenceObserver = (reference: TypeScriptMorphNode) => boolean;
type RuntimeCallProof = (expression: Expression) => boolean;

function sourceMemberFunction(declaration: TypeScriptMorphNode): BuilderFunction | undefined {
    if (
        TypeScriptMorphNode.isMethodDeclaration(declaration) || TypeScriptMorphNode.isFunctionDeclaration(declaration)
    ) {
        return declaration;
    }
    const initializer = TypeScriptMorphNode.isPropertyAssignment(declaration)
        ? declaration.getInitializer()
        : undefined;
    return TypeScriptMorphNode.isArrowFunction(initializer) || TypeScriptMorphNode.isFunctionExpression(initializer)
        ? initializer
        : undefined;
}

function sourceMemberCallIsPure(declaration: TypeScriptMorphNode): boolean {
    if (declaration.getSourceFile().isDeclarationFile()) {
        return false;
    }
    const target = sourceMemberFunction(declaration);
    return target?.getBody() !== undefined && builderCallIsPure(target);
}

function calledMemberIsPure(reference: TypeScriptMorphNode, proveRuntimeCall: RuntimeCallProof): boolean {
    if (!TypeScriptMorphNode.isPropertyAccessExpression(reference) || proveRuntimeCall(reference)) {
        return true;
    }
    const symbol = reference.getSymbol();
    if (symbol === undefined) {
        return false;
    }
    const [ declaration, additional ] = symbol.getDeclarations();
    return declaration !== undefined && additional === undefined && sourceMemberCallIsPure(declaration);
}

function referenceCreatesAlias(reference: TypeScriptMorphNode, observe: ReferenceObserver): boolean {
    const name = referenceAliasName(reference);
    return name !== undefined && bindingReferenceTargets(name).every(observe);
}

function referenceContinuesObservation(reference: TypeScriptMorphNode, observe: ReferenceObserver): boolean {
    const parent = reference.getParent();
    return (TypeScriptMorphNode.isPropertyAccessExpression(parent) ||
        TypeScriptMorphNode.isParenthesizedExpression(parent) || TypeScriptMorphNode.isSpreadAssignment(parent) ||
        TypeScriptMorphNode.isObjectLiteralExpression(parent)) && observe(parent);
}

function referenceCallsValue(reference: TypeScriptMorphNode, proveRuntimeCall: RuntimeCallProof): boolean {
    const parent = reference.getParent();
    return TypeScriptMorphNode.isCallExpression(parent) && parent.getExpression() === reference &&
        calledMemberIsPure(reference, proveRuntimeCall);
}

function referencePreservesShape(
    reference: TypeScriptMorphNode,
    observe: ReferenceObserver,
    proveRuntimeCall: RuntimeCallProof
): boolean {
    return referenceDeclaresBinding(reference) || referenceIsModuleBinding(reference) ||
        referenceCreatesAlias(reference, observe) || referenceContinuesObservation(reference, observe) ||
        referenceCallsValue(reference, proveRuntimeCall);
}

export function bindingShapeIsStable(name: Identifier, proveRuntimeCall: RuntimeCallProof): boolean {
    if (hasDynamicScope(name.getSourceFile())) {
        return false;
    }
    const pending = new Set(bindingReferenceTargets(name));
    const observe: ReferenceObserver = function (reference) {
        pending.add(reference);
        return true;
    };
    for (const reference of pending) {
        if (!referencePreservesShape(reference, observe, proveRuntimeCall)) {
            return false;
        }
    }
    return true;
}

export function expressionBindingShapeIsStable(expression: Expression, proveRuntimeCall: RuntimeCallProof): boolean {
    const node = unwrapExpression(expression);
    if (TypeScriptMorphNode.isIdentifier(node)) {
        return bindingShapeIsStable(node, proveRuntimeCall);
    }
    if (TypeScriptMorphNode.isPropertyAccessExpression(node) || TypeScriptMorphNode.isCallExpression(node)) {
        return expressionBindingShapeIsStable(node.getExpression(), proveRuntimeCall);
    }
    return false;
}
