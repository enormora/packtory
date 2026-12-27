import { constant } from 'remeda';
import {
    Node as TypeScriptMorphNode,
    type Identifier,
    type ImportDeclaration,
    type SourceFile,
    type Statement
} from 'ts-morph';
import { bindingShapeIsStable } from '../binding-stability.ts';
import { breadthFirstClosure } from '../../directed-graph/breadth-first-closure.ts';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import { isPackageSource } from './package-export.ts';
import type { GlobalObjectWriters, StateRoot } from './global-object.ts';
import { dependencySpecifiers, packageRootOf } from './package-module-graph.ts';
import { createReachability, createRecursionSafeMemo, type Memo } from './state-root-reachability.ts';
import { resolveModuleOnce } from './package-resolution.ts';

export type StatementCleanliness = (statement: Statement) => boolean;

export type PackageStateTrust = {
    readonly consumersKeepShape: (root: StateRoot) => boolean;
    readonly trustsAt: (root: StateRoot, statement: Statement) => boolean;
};

function createMemo<Key, Value>(): Memo<Key, Value> {
    const values = new Map<Key, { readonly value: Value; }>();
    return function (key, compute) {
        const known = values.get(key) ?? { value: compute() };
        values.set(key, known);
        return known.value;
    };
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
): ReadonlyMap<StateRoot, readonly ImportDeclaration[]> {
    const byRoot = new Map<StateRoot, ImportDeclaration[]>();
    for (const declaration of source.getImportDeclarations()) {
        const root = importedRoot(declaration, resolve);
        if (root !== undefined) {
            const imports = byRoot.get(root) ?? [];
            imports.push(declaration);
            byRoot.set(root, imports);
        }
    }
    return byRoot;
}

function readRootImportNames(
    sources: readonly SourceFile[],
    resolve: RuntimeModuleResolver
): (root: StateRoot) => readonly Identifier[] {
    const bySnapshot = new WeakMap<SourceFile['compilerNode'], ReturnType<typeof indexImportsByRoot>>();
    return function (root) {
        return sources.flatMap(function (source) {
            const snapshot = source.compilerNode;
            const byRoot = bySnapshot.get(snapshot) ?? indexImportsByRoot(source, resolve);
            bySnapshot.set(snapshot, byRoot);
            return (byRoot.get(root) ?? []).flatMap(importedNames);
        });
    };
}

function closureOf<Value>(seeds: readonly Value[], expand: (current: Value) => readonly Value[]): ReadonlySet<Value> {
    return breadthFirstClosure(seeds, expand, undefined, undefined);
}

function indexDirectImporters(
    dependencies: ReadonlyMap<SourceFile, readonly string[]>,
    resolve: RuntimeModuleResolver
): ReadonlyMap<SourceFile, Set<SourceFile>> {
    const direct = new Map<SourceFile, Set<SourceFile>>();
    for (const [ source, specifiers ] of dependencies) {
        for (const specifier of specifiers) {
            const dependency = resolveModuleOnce(resolve, specifier, source);
            if (dependency !== undefined) {
                direct.set(dependency, (direct.get(dependency) ?? new Set<SourceFile>()).add(source));
            }
        }
    }
    return direct;
}

function createImporters(
    sources: readonly SourceFile[],
    resolve: RuntimeModuleResolver
): (module: SourceFile) => ReadonlySet<SourceFile> {
    const dependencies = new Map(sources.map(function (source) {
        return [ source, dependencySpecifiers(source) ];
    }));
    let direct: ReadonlyMap<SourceFile, Set<SourceFile>> | null = null;
    function directImporters(module: SourceFile): readonly SourceFile[] {
        direct = direct ?? indexDirectImporters(dependencies, resolve);
        return Array.from(direct.get(module) ?? []);
    }
    const memo = createMemo<SourceFile, ReadonlySet<SourceFile>>();
    return function (module) {
        return memo(module, function () {
            return closureOf(directImporters(module), directImporters);
        });
    };
}

type Importers = (module: SourceFile) => ReadonlySet<SourceFile>;

function mayRunBefore(importersOf: Importers, earlier: Statement, later: Statement): boolean {
    const earlierSource = earlier.getSourceFile();
    const laterSource = later.getSourceFile();
    if (earlierSource === laterSource) {
        return earlier.getPos() <= later.getPos();
    }
    return !importersOf(laterSource).has(earlierSource) || importersOf(earlierSource).has(laterSource);
}

function topLevelStatements(sources: readonly SourceFile[]): readonly Statement[] {
    return sources.flatMap(function (source) {
        return source.getStatements();
    });
}

export function createPackageStateTrust(
    bundleSources: readonly SourceFile[],
    resolve: RuntimeModuleResolver,
    isClean: StatementCleanliness,
    globalObjectWriters: () => GlobalObjectWriters
): PackageStateTrust {
    const sources = bundleSources.filter(function (source) {
        return !isPackageSource(source) && !source.isDeclarationFile();
    });
    const importersOf = createImporters(sources, resolve);
    const importNamesFor = readRootImportNames(sources, resolve);
    const stableRoots = createMemo<StateRoot, boolean>();
    const reachingStatements = createMemo<string, readonly Statement[]>();
    const cleanStatements = createRecursionSafeMemo<Statement>();
    const trustedStatements = createMemo<string, Memo<Statement, boolean>>();

    function statementsBefore(root: string, statement: Statement): readonly Statement[] {
        const candidates = reachingStatements(root, function () {
            return topLevelStatements(sources).filter(createReachability(root));
        });
        function earlierThan(current: Statement): readonly Statement[] {
            return candidates.filter(function (candidate) {
                return !candidate.wasForgotten() && mayRunBefore(importersOf, candidate, current);
            });
        }
        return Array.from(closureOf(earlierThan(statement), earlierThan));
    }

    function consumersKeepShape(root: StateRoot): boolean {
        return stableRoots(root, function () {
            return importNamesFor(root).every(function (name) {
                return bindingShapeIsStable(name, constant(true));
            });
        });
    }

    function trustsPackageAt(root: string, statement: Statement): boolean {
        const trusted = trustedStatements(root, createMemo<Statement, boolean>);
        return trusted(statement, function () {
            return consumersKeepShape(root) && statementsBefore(root, statement).every(function (earlier) {
                return cleanStatements(earlier, function () {
                    return isClean(earlier);
                });
            });
        });
    }

    return {
        consumersKeepShape,
        trustsAt(root, statement) {
            if (typeof root !== 'string') {
                const writers = globalObjectWriters();
                return !writers.bundleWritesGlobals && writers.packageRoots.every(function (writer) {
                    return trustsPackageAt(writer, statement);
                });
            }
            return trustsPackageAt(root, statement);
        }
    };
}
