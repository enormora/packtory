import {
    Node as TypeScriptMorphNode,
    type Expression,
    type Identifier,
    type ReferenceEntry,
    type Node as TypeScriptMorphNodeType,
    type ts
} from 'ts-morph';
import { unwrapExpression } from './expression-unwrapping.ts';
import { hasDynamicScope } from './dynamic-scope.ts';
import { builderCallIsPure, type BuilderFunction } from './liveness/builder-return.ts';
import {
    referenceAliasName,
    referenceDeclaresBinding,
    referenceMayUseBinding,
    referenceTarget,
    bindingReferenceTargets
} from './reference-target.ts';

type ReferenceObserver = (reference: TypeScriptMorphNodeType) => boolean;
type RuntimeCallProof = (expression: Expression) => boolean;

function referenceIsModuleBinding(reference: TypeScriptMorphNodeType): boolean {
    const parent = reference.getParent();
    return TypeScriptMorphNode.isImportSpecifier(parent) || TypeScriptMorphNode.isExportSpecifier(parent) ||
        TypeScriptMorphNode.isImportClause(parent);
}

function referencePreservesBinding(reference: ReferenceEntry, name: Identifier): boolean {
    if (!reference.isWriteAccess()) {
        return true;
    }
    const node = referenceTarget(reference);
    return node === name || referenceDeclaresBinding(node) || referenceIsModuleBinding(node);
}

type StabilityResults = WeakMap<ts.Node, { readonly stable: boolean; }>;

const stabilityResults = new WeakMap<ts.SourceFile, StabilityResults>();

function referencesPreserveBinding(name: Identifier): boolean {
    return !hasDynamicScope(name.getSourceFile()) && name
        .findReferences()
        .flatMap(function (group) {
            return group.getReferences();
        })
        .every(function (reference) {
            return referencePreservesBinding(reference, name);
        });
}

export function bindingValueIsStable(name: Identifier): boolean {
    const snapshot = name.getSourceFile().compilerNode;
    const results = stabilityResults.get(snapshot) ?? new WeakMap<ts.Node, { readonly stable: boolean; }>();
    stabilityResults.set(snapshot, results);
    const result = results.get(name.compilerNode) ?? { stable: referencesPreserveBinding(name) };
    results.set(name.compilerNode, result);
    return result.stable;
}

function bindingReferencesOnlyObserveValue(name: Identifier, observe: ReferenceObserver): boolean {
    return bindingReferenceTargets(name).every(observe);
}

export function bindingHasOnlyUses(
    name: TypeScriptMorphNodeType,
    declaration: TypeScriptMorphNodeType,
    allowed: ReadonlySet<TypeScriptMorphNodeType>
): boolean {
    if (!TypeScriptMorphNode.isIdentifier(name)) {
        return false;
    }
    const symbol = name.getSymbol();
    if (symbol === undefined) {
        return false;
    }
    const [ first, additional ] = symbol.getDeclarations();
    return first === declaration && additional === undefined &&
        bindingReferencesOnlyObserveValue(name, function (reference) {
            return reference === name || allowed.has(reference) || !referenceMayUseBinding(reference, declaration);
        });
}

function sourceMemberFunction(declaration: TypeScriptMorphNodeType): BuilderFunction | undefined {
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

function sourceMemberCallIsPure(declaration: TypeScriptMorphNodeType): boolean {
    if (declaration.getSourceFile().isDeclarationFile()) {
        return false;
    }
    const target = sourceMemberFunction(declaration);
    return target?.getBody() !== undefined && builderCallIsPure(target);
}

function calledMemberIsPure(reference: TypeScriptMorphNodeType, proveRuntimeCall: RuntimeCallProof): boolean {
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

function referenceCreatesAlias(reference: TypeScriptMorphNodeType, observe: ReferenceObserver): boolean {
    const name = referenceAliasName(reference);
    return name !== undefined && bindingReferencesOnlyObserveValue(name, observe);
}

function referenceContinuesObservation(reference: TypeScriptMorphNodeType, observe: ReferenceObserver): boolean {
    const parent = reference.getParent();
    if (TypeScriptMorphNode.isPropertyAccessExpression(parent)) {
        return observe(parent);
    }
    if (TypeScriptMorphNode.isParenthesizedExpression(parent) || TypeScriptMorphNode.isSpreadAssignment(parent)) {
        return observe(parent);
    }
    return TypeScriptMorphNode.isObjectLiteralExpression(parent) && observe(parent);
}

function referenceCallsValue(reference: TypeScriptMorphNodeType, proveRuntimeCall: RuntimeCallProof): boolean {
    const parent = reference.getParent();
    return TypeScriptMorphNode.isCallExpression(parent) && parent.getExpression() === reference &&
        calledMemberIsPure(reference, proveRuntimeCall);
}

function referenceIsTypeOnly(reference: TypeScriptMorphNodeType): boolean {
    const parent = reference.getParent();
    return TypeScriptMorphNode.isQualifiedName(parent)
        ? referenceIsTypeOnly(parent)
        : TypeScriptMorphNode.isTypeNode(parent);
}

function referencePreservesShape(
    reference: TypeScriptMorphNodeType,
    observe: ReferenceObserver,
    proveRuntimeCall: RuntimeCallProof
): boolean {
    return referenceDeclaresBinding(reference) || referenceIsModuleBinding(reference) ||
        referenceIsTypeOnly(reference) ||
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
