import { constant } from 'remeda';
import {
    Node as TypeScriptMorphNode,
    type Identifier,
    type FunctionDeclaration,
    type Node as TypeScriptMorphNodeType,
    type SourceFile
} from 'ts-morph';
import { bindingValueIsStable } from '../binding-stability.ts';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createClosureValue } from './function-object.ts';
import { createFixedRecord, dataSlot } from './object-model.ts';
import { createLocalScope, declarationOf } from './evaluation-context.ts';
import { intrinsicUndefinedValue } from './global-reference.ts';
import type { PackageModule } from './evaluation-environment.ts';
import {
    packageExportBinding,
    type PackageBinding,
    type PackageExportDeclaration
} from './package-export.ts';

type PackageModules = (source: SourceFile) => PackageModule;

const functionValues = new WeakMap<FunctionDeclaration, { readonly value: AbstractValue | undefined; }>();

function stableFunctionValue(declaration: FunctionDeclaration): AbstractValue | undefined {
    return bindingValueIsStable(declaration.getNameNodeOrThrow())
        ? createClosureValue(declaration, createLocalScope(new Map()), undefined, { persistent: false })
        : undefined;
}

function functionValue(declaration: FunctionDeclaration): AbstractValue | undefined {
    const known = functionValues.get(declaration) ?? { value: stableFunctionValue(declaration) };
    functionValues.set(declaration, known);
    return known.value;
}

function declarationValue(declaration: PackageExportDeclaration, modules: PackageModules): AbstractValue | undefined {
    return TypeScriptMorphNode.isVariableDeclaration(declaration)
        ? modules(declaration.getSourceFile()).bindingValue(declaration)
        : functionValue(declaration);
}

export function packageBindingValue(binding: PackageBinding, modules: PackageModules): AbstractValue | undefined {
    return TypeScriptMorphNode.isSourceFile(binding)
        ? modules(binding).namespace()
        : declarationValue(binding, modules);
}

export function createNamespaceValue(source: SourceFile, modules: PackageModules): AbstractValue {
    const namespace = createFixedRecord(function (key) {
        const binding = packageExportBinding(source, key);
        const value = binding === undefined
            ? undefined
            : packageBindingValue(binding, modules) ?? opaqueResult('value');
        return value === undefined ? undefined : { ...dataSlot(value), writable: false, configurable: false };
    }, constant(undefined));
    return { value: namespace };
}

function isModuleDeclaration(
    declaration: TypeScriptMorphNodeType | undefined
): declaration is PackageExportDeclaration {
    return TypeScriptMorphNode.isVariableDeclaration(declaration) ||
        TypeScriptMorphNode.isFunctionDeclaration(declaration);
}

export function moduleBindingValue(identifier: Identifier, modules: PackageModules): AbstractValue | undefined {
    const declaration = declarationOf(identifier);
    return isModuleDeclaration(declaration)
        ? packageBindingValue(declaration, modules)
        : intrinsicUndefinedValue(identifier);
}
