import { constant } from 'remeda';
import { Node as TypeScriptMorphNode, type SourceFile } from 'ts-morph';
import { opaqueResult, type AbstractValue } from './abstract-value.ts';
import { createFixedRecord, dataSlot } from './object-model.ts';
import type { PackageModule } from './evaluation-environment.ts';
import {
    packageExportBinding,
    type PackageBinding,
    type PackageExportDeclaration
} from './package-export.ts';

type PackageModules = (source: SourceFile) => PackageModule;

function declarationValue(declaration: PackageExportDeclaration, modules: PackageModules): AbstractValue | undefined {
    return modules(declaration.getSourceFile()).bindingValue(declaration);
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
        return value === undefined ? undefined : dataSlot(value);
    }, constant(undefined));
    return { value: namespace };
}
