import { Node as TypeScriptMorphNode, type SourceFile, type Statement } from 'ts-morph';
import { declaredExport, type PackageBinding, type ModuleExportLookup } from './package-declaration.ts';
import { localSpecifierExport } from './local-specifier-export.ts';
import { reexportBinding } from './reexport-binding.ts';

export const maximumReexportDepth = 64;

function statementExport(
    statement: Statement,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    if (!TypeScriptMorphNode.isExportDeclaration(statement)) {
        return declaredExport(statement, name);
    }
    const specifier = statement.getModuleSpecifierValue();
    return specifier === undefined
        ? localSpecifierExport(statement, name, lookupModuleExport)
        : reexportBinding(statement, specifier, name, lookupModuleExport);
}

function exportBindingWithin(source: SourceFile, name: string, depth: number): PackageBinding | undefined {
    if (depth > maximumReexportDepth) {
        return undefined;
    }
    const lookupModuleExport: ModuleExportLookup = function (target, targetName) {
        return exportBindingWithin(target, targetName, depth + 1);
    };
    for (const statement of source.getStatements()) {
        const found = statementExport(statement, name, lookupModuleExport);
        if (found !== undefined) {
            return found;
        }
    }
    return undefined;
}

type KnownExport = { readonly binding: PackageBinding | undefined; };

const knownExports = new WeakMap<SourceFile, Map<string, KnownExport>>();

export function packageExportBinding(source: SourceFile, name: string): PackageBinding | undefined {
    const exports = knownExports.get(source) ?? new Map<string, KnownExport>();
    knownExports.set(source, exports);
    const known = exports.get(name) ?? { binding: exportBindingWithin(source, name, 0) };
    exports.set(name, known);
    return known.binding;
}

export function isPackageSource(source: SourceFile): boolean {
    return source.getFilePath().includes('/node_modules/');
}
