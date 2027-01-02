import {
    Node as TypeScriptMorphNode,
    type Identifier,
    type ImportDeclaration,
    type SourceFile,
    type Statement
} from 'ts-morph';
import { computeOnce } from '../../common/compute-once.ts';
import { resolveRuntimeModule, type RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { StateRoot } from './global-object.ts';
import { resolveModuleOnce } from './package-resolution.ts';

const maximumModuleExpansions = 256;

function moduleSpecifierOf(statement: Statement): string | undefined {
    if (TypeScriptMorphNode.isImportDeclaration(statement)) {
        return statement.getModuleSpecifierValue();
    }
    return TypeScriptMorphNode.isExportDeclaration(statement) ? statement.getModuleSpecifierValue() : undefined;
}

export function dependencySpecifiers(source: SourceFile): readonly string[] {
    return source.getStatements().map(moduleSpecifierOf).filter(function (specifier) {
        return specifier !== undefined;
    });
}

export function resolvedDependencies(source: SourceFile, resolve: RuntimeModuleResolver): readonly SourceFile[] {
    return dependencySpecifiers(source).flatMap(function (specifier) {
        const dependency = resolveModuleOnce(resolve, specifier, source);
        return dependency === undefined ? [] : [ dependency ];
    });
}

export function staticDependencies(source: SourceFile): readonly SourceFile[] {
    return resolvedDependencies(source, resolveRuntimeModule);
}

export function packageRootOf(source: SourceFile): string {
    const filePath = source.getFilePath();
    const marker = '/node_modules/';
    if (!filePath.includes(marker)) {
        return filePath;
    }
    const nameStart = filePath.lastIndexOf(marker) + marker.length;
    const scopeEnd = filePath.startsWith('@', nameStart) ? filePath.indexOf('/', nameStart) + 1 : nameStart;
    return filePath.slice(0, filePath.indexOf('/', scopeEnd));
}

function importedRoot(declaration: ImportDeclaration, resolve: RuntimeModuleResolver): StateRoot | undefined {
    const module = resolveModuleOnce(resolve, declaration.getModuleSpecifierValue(), declaration.getSourceFile());
    return module === undefined ? undefined : packageRootOf(module);
}

function importedNames(declaration: ImportDeclaration): readonly Identifier[] {
    const named = declaration.getNamedImports().map(function (specifier) {
        return specifier.getAliasNode() ?? specifier.getNameNode();
    });
    return [ declaration.getDefaultImport(), declaration.getNamespaceImport(), ...named ]
        .filter(function isIdentifierName(name): name is Identifier {
            return TypeScriptMorphNode.isIdentifier(name);
        });
}

function indexImportsByRoot(
    source: SourceFile,
    resolve: RuntimeModuleResolver
): ReadonlyMap<StateRoot | undefined, readonly ImportDeclaration[]> {
    return Map.groupBy(source.getImportDeclarations(), function (declaration) {
        return importedRoot(declaration, resolve);
    });
}

export function readRootImportNames(
    sources: readonly SourceFile[],
    resolve: RuntimeModuleResolver
): (root: StateRoot) => readonly Identifier[] {
    const bySnapshot = new WeakMap<SourceFile['compilerNode'], ReturnType<typeof indexImportsByRoot>>();
    return function (root) {
        return sources.flatMap(function (source) {
            const byRoot = computeOnce(bySnapshot, source.compilerNode, function () {
                return indexImportsByRoot(source, resolve);
            });
            return (byRoot.get(root) ?? []).flatMap(importedNames);
        });
    };
}

function cycleStaysInPackage(stack: readonly SourceFile[], repeated: SourceFile): boolean {
    const cycle = stack.slice(stack.indexOf(repeated));
    const root = packageRootOf(repeated);
    return cycle.every(function (module) {
        return packageRootOf(module) === root;
    });
}

function walkPackageGraph(source: SourceFile): boolean {
    const finished = new Set<SourceFile>();
    let expansions = 0;
    function leavesThrough(module: SourceFile, stack: readonly SourceFile[]): boolean {
        if (finished.has(module)) {
            return false;
        }
        expansions += 1;
        const leaves = expansions > maximumModuleExpansions || staticDependencies(module).some(function (dependency) {
            return stack.includes(dependency)
                ? !cycleStaysInPackage(stack, dependency)
                : leavesThrough(dependency, [ ...stack, dependency ]);
        });
        finished.add(module);
        return leaves;
    }
    return !leavesThrough(source, [ source ]);
}

const selfContainedGraphs = new WeakMap<SourceFile, boolean>();

export function packageGraphIsSelfContained(source: SourceFile): boolean {
    return computeOnce(selfContainedGraphs, source, function () {
        return walkPackageGraph(source);
    });
}
