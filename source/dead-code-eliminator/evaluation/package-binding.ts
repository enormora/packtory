import { Node as TypeScriptMorphNode, type SourceFile } from 'ts-morph';
import { opaqueResult, dataSlot, type AbstractValue, type PropertySlot, type SlotEntries } from './abstract-value.ts';
import { createFixedRecord } from './allocated-record.ts';
import type { PackageModule } from './evaluation-environment.ts';
import { packageExportBinding } from './package-export.ts';
import { packageExportNames } from './package-export-name.ts';
import type { PackageExportDeclaration, PackageBinding } from './package-declaration.ts';

type PackageModules = (source: SourceFile) => PackageModule;

function declarationValue(declaration: PackageExportDeclaration, modules: PackageModules): AbstractValue | undefined {
    return modules(declaration.getSourceFile()).bindingValue(declaration);
}

export function packageBindingValue(binding: PackageBinding, modules: PackageModules): AbstractValue | undefined {
    return TypeScriptMorphNode.isSourceFile(binding)
        ? modules(binding).namespace()
        : declarationValue(binding, modules);
}

function namespaceSlot(source: SourceFile, key: string, modules: PackageModules): PropertySlot | undefined {
    const binding = packageExportBinding(source, key);
    const value = binding === undefined
        ? undefined
        : packageBindingValue(binding, modules) ?? opaqueResult('value');
    return value === undefined ? undefined : dataSlot(value);
}

function hasSlot(entry: readonly [string, PropertySlot | undefined]): entry is readonly [string, PropertySlot] {
    return entry[1] !== undefined;
}

function namespaceEntries(source: SourceFile, modules: PackageModules): SlotEntries | undefined {
    const entries = packageExportNames(source)?.map(function (name) {
        return [ name, namespaceSlot(source, name, modules) ] as const;
    });
    return entries?.every(hasSlot) === true ? entries : undefined;
}

export function createNamespaceValue(source: SourceFile, modules: PackageModules): AbstractValue {
    const namespace = createFixedRecord(function (key) {
        return namespaceSlot(source, key, modules);
    }, function () {
        return namespaceEntries(source, modules);
    });
    return { value: namespace };
}
