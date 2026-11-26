import {
    Node as TypeScriptMorphNode,
    type Identifier,
    type Node as TypeScriptMorphNodeType,
    type SourceFile
} from 'ts-morph';
import { bindingValueIsStable } from '../binding-stability.ts';
import { closureResult, opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createLocalScope, declarationOf } from './evaluation-context.ts';
import { intrinsicUndefinedValue } from './global-reference.ts';
import type { PackageModule } from './evaluation-environment.ts';
import {
    packageExportBinding,
    type PackageBinding,
    type PackageExportDeclaration
} from './package-export.ts';
import { evaluated } from './primitive-value.ts';

type PackageModules = (source: SourceFile) => PackageModule;

function declarationValue(declaration: PackageExportDeclaration, modules: PackageModules): AbstractValue | undefined {
    if (TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        return modules(declaration.getSourceFile()).bindingValue(declaration);
    }
    return bindingValueIsStable(declaration.getNameNodeOrThrow())
        ? closureResult(declaration, createLocalScope(new Map()))
        : undefined;
}

export function packageBindingValue(binding: PackageBinding, modules: PackageModules): AbstractValue | undefined {
    return TypeScriptMorphNode.isSourceFile(binding)
        ? modules(binding).namespace()
        : declarationValue(binding, modules);
}

export function createNamespaceValue(source: SourceFile, modules: PackageModules): AbstractValue {
    return {
        value: {
            mutable: false,
            propertyReference(key) {
                const binding = packageExportBinding(source, key);
                const value = binding === undefined
                    ? evaluated(undefined)
                    : packageBindingValue(binding, modules) ?? opaqueResult('value');
                return { value };
            }
        }
    };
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
