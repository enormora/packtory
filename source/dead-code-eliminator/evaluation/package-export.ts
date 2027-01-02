import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type ClassDeclaration,
    type ExportDeclaration,
    type ImportSpecifier,
    type NamespaceImport,
    type FunctionDeclaration,
    type SourceFile,
    type Statement,
    type VariableDeclaration
} from 'ts-morph';
import { identity, isDefined, isString, sortBy } from 'remeda';
import { computeOnce } from '../../common/compute-once.ts';
import { bindingValueIsStable } from '../binding-stability.ts';
import { resolvePackageModule } from './package-resolution.ts';

export type PackageExportDeclaration = ClassDeclaration | FunctionDeclaration | VariableDeclaration;

export type PackageBinding = PackageExportDeclaration | SourceFile;

const stableDeclarations = new WeakMap<PackageExportDeclaration, boolean>();

export function declarationIsStable(declaration: PackageExportDeclaration): boolean {
    const name = declaration.getNameNode();
    return computeOnce(stableDeclarations, declaration, function () {
        return TypeScriptMorphNode.isIdentifier(name) && bindingValueIsStable(name);
    });
}

type ModuleExportLookup = (source: SourceFile, name: string) => PackageBinding | undefined;

const maximumReexportDepth = 64;

function importedModule(declaration: ImportSpecifier | NamespaceImport): SourceFile | undefined {
    const importDeclaration = declaration.getFirstAncestorByKindOrThrow(SyntaxKind.ImportDeclaration);
    return resolvePackageModule(importDeclaration.getModuleSpecifierValue(), declaration.getSourceFile());
}

function importedBinding(
    declaration: TypeScriptMorphNode | undefined,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const namespace = declaration?.asKind(SyntaxKind.NamespaceImport);
    if (namespace !== undefined) {
        return importedModule(namespace);
    }
    const specifier = declaration?.asKind(SyntaxKind.ImportSpecifier);
    if (specifier === undefined) {
        return undefined;
    }
    const target = importedModule(specifier);
    return target === undefined ? undefined : lookupModuleExport(target, specifier.getName());
}

function isNamedDeclaration(node: TypeScriptMorphNode | undefined): node is ClassDeclaration | FunctionDeclaration {
    return TypeScriptMorphNode.isFunctionDeclaration(node) || TypeScriptMorphNode.isClassDeclaration(node);
}

function localBinding(
    declaration: TypeScriptMorphNode | undefined,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    if (isNamedDeclaration(declaration) || TypeScriptMorphNode.isVariableDeclaration(declaration)) {
        return declaration;
    }
    return importedBinding(declaration, lookupModuleExport);
}

function declaredExport(statement: Statement, name: string): PackageExportDeclaration | undefined {
    if (isNamedDeclaration(statement)) {
        return statement.hasExportKeyword() && statement.getName() === name ? statement : undefined;
    }
    if (!TypeScriptMorphNode.isVariableStatement(statement) || !statement.hasExportKeyword()) {
        return undefined;
    }
    return statement.getDeclarations().find(function (declaration) {
        return declaration.getName() === name;
    });
}

function exportedNameOf(specifier: ReturnType<ExportDeclaration['getNamedExports']>[number]): string {
    return specifier.getAliasNode()?.getText() ?? specifier.getName();
}

function localSpecifierExport(
    declaration: ExportDeclaration,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const specifier = declaration.getNamedExports().find(function (candidate) {
        return exportedNameOf(candidate) === name;
    });
    const [ target ] = specifier?.getLocalTargetDeclarations() ?? [];
    return localBinding(target, lookupModuleExport);
}

function namedReexportBinding(
    declaration: ExportDeclaration,
    target: SourceFile,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const specifiers = declaration.getNamedExports();
    if (specifiers.length === 0) {
        return name === 'default' ? undefined : lookupModuleExport(target, name);
    }
    const specifier = specifiers.find(function (candidate) {
        return exportedNameOf(candidate) === name;
    });
    return specifier === undefined ? undefined : lookupModuleExport(target, specifier.getName());
}

function reexportBinding(
    declaration: ExportDeclaration,
    specifier: string,
    name: string,
    lookupModuleExport: ModuleExportLookup
): PackageBinding | undefined {
    const target = resolvePackageModule(specifier, declaration.getSourceFile());
    if (target === undefined) {
        return undefined;
    }
    const namespace = declaration.getNamespaceExport();
    if (namespace === undefined) {
        return namedReexportBinding(declaration, target, name, lookupModuleExport);
    }
    return namespace.getName() === name ? target : undefined;
}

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
    const exports = computeOnce(knownExports, source, function (): Map<string, KnownExport> {
        return new Map();
    });
    return computeOnce(exports, name, function () {
        return { binding: exportBindingWithin(source, name, 0) };
    })
        .binding;
}

type ExportNames = readonly string[] | undefined;

function namedDeclarationExportNames(declaration: ClassDeclaration | FunctionDeclaration): ExportNames {
    if (!declaration.hasExportKeyword()) {
        return [];
    }
    return [ declaration.isDefaultExport() ? 'default' : declaration.getNameOrThrow() ];
}

function variableExportNames(statement: Statement): ExportNames {
    if (!TypeScriptMorphNode.isVariableStatement(statement) || !statement.hasExportKeyword()) {
        return [];
    }
    const names = statement.getDeclarations().map(function (declaration) {
        const name = declaration.getNameNode();
        return name.asKind(SyntaxKind.Identifier)?.getText();
    });
    return names.every(isString) ? names : undefined;
}

function declaredExportNames(statement: Statement): ExportNames {
    if (isNamedDeclaration(statement)) {
        return namedDeclarationExportNames(statement);
    }
    if (TypeScriptMorphNode.isExportAssignment(statement)) {
        return [ 'default' ];
    }
    return variableExportNames(statement);
}

function explicitExportNames(statement: Statement): ExportNames {
    if (!TypeScriptMorphNode.isExportDeclaration(statement)) {
        return declaredExportNames(statement);
    }
    const namespace = statement.getNamespaceExport();
    return namespace === undefined ? statement.getNamedExports().map(exportedNameOf) : [ namespace.getName() ];
}

function starSpecifier(statement: Statement): string | undefined {
    const isNamespaceOrNamed = !TypeScriptMorphNode.isExportDeclaration(statement) ||
        statement.getNamespaceExport() !== undefined || statement.getNamedExports().length > 0;
    return isNamespaceOrNamed ? undefined : statement.getModuleSpecifierValue();
}

function combinedExportNames(explicit: readonly string[], starred: readonly string[]): ExportNames {
    const starNames = starred.filter(function (name) {
        return name !== 'default' && !explicit.includes(name);
    });
    const unique = new Set(starNames);
    return unique.size === starNames.length ? [ ...explicit, ...unique ] : undefined;
}

type StatementNames = { readonly starred: boolean; readonly names: readonly string[]; };

function statementNames(
    statement: Statement,
    starNames: (specifier: string) => ExportNames
): StatementNames | undefined {
    const specifier = starSpecifier(statement);
    const names = specifier === undefined ? explicitExportNames(statement) : starNames(specifier);
    return names === undefined ? undefined : { starred: specifier !== undefined, names };
}

function namesOf(collected: readonly StatementNames[], starred: boolean): readonly string[] {
    return collected
        .filter(function (entry) {
            return entry.starred === starred;
        })
        .flatMap(function (entry) {
            return entry.names;
        });
}

function exportNamesWithin(source: SourceFile, visiting: ReadonlySet<SourceFile>): ExportNames {
    if (visiting.size > maximumReexportDepth) {
        return undefined;
    }
    const nested = new Set([ ...visiting, source ]);
    function starNames(specifier: string): ExportNames {
        const target = resolvePackageModule(specifier, source);
        if (target === undefined) {
            return undefined;
        }
        return nested.has(target) ? [] : exportNamesWithin(target, nested);
    }
    const collected = source.getStatements().map(function (statement) {
        return statementNames(statement, starNames);
    });
    return collected.every(isDefined)
        ? combinedExportNames(namesOf(collected, false), namesOf(collected, true))
        : undefined;
}

type KnownExportNames = { readonly names: ExportNames; };

const knownExportNames = new WeakMap<SourceFile, KnownExportNames>();

function sortedExportNames(source: SourceFile): ExportNames {
    const names = exportNamesWithin(source, new Set());
    return names === undefined ? undefined : sortBy(names, identity());
}

export function packageExportNames(source: SourceFile): ExportNames {
    return computeOnce(knownExportNames, source, function () {
        return { names: sortedExportNames(source) };
    })
        .names;
}

export function isPackageSource(source: SourceFile): boolean {
    return source.getFilePath().includes('/node_modules/');
}
