import { constant } from 'remeda';
import {
    Node as TypeScriptMorphNode,
    SyntaxKind,
    type Identifier,
    type ImportDeclaration,
    type Node as TypeScriptMorphNodeType,
    type SourceFile,
    type Statement
} from 'ts-morph';
import { bindingShapeIsStable } from '../binding-stability.ts';
import { breadthFirstClosure } from '../../directed-graph/breadth-first-closure.ts';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import { isPackageSource } from './package-export.ts';
import { globalObjectRoot, type StateRoot } from './global-object.ts';
import { packageRootOf, resolvedDependencies } from './package-module-graph.ts';
import { resolveModuleOnce } from './package-resolution.ts';

export type StatementCleanliness = (statement: Statement) => boolean;

export type PackageStateTrust = {
    readonly consumersKeepShape: (root: StateRoot) => boolean;
    readonly trustsAt: (root: StateRoot, statement: Statement) => boolean;
};

type Memo<Key, Value> = (key: Key, compute: () => Value) => Value;

function createMemo<Key, Value>(): Memo<Key, Value> {
    const values = new Map<Key, { readonly value: Value; }>();
    return function (key, compute) {
        const known = values.get(key) ?? { value: compute() };
        values.set(key, known);
        return known.value;
    };
}

function createRecursionSafeMemo<Key>(): Memo<Key, boolean> {
    const values = new Map<Key, boolean>();
    return function (key, compute) {
        const known = values.get(key);
        if (known !== undefined) {
            return known;
        }
        values.set(key, false);
        const value = compute();
        values.set(key, value);
        return value;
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

function rootImportNames(
    sources: readonly SourceFile[],
    root: StateRoot,
    resolve: RuntimeModuleResolver
): readonly Identifier[] {
    return sources
        .flatMap(function (source) {
            return source.getImportDeclarations().filter(function (declaration) {
                return importedRoot(declaration, resolve) === root;
            });
        })
        .flatMap(importedNames);
}

function referencedDeclarations(identifier: Identifier): readonly TypeScriptMorphNodeType[] {
    const symbol = identifier.getSymbol();
    const target = symbol?.isAlias() === true ? symbol.getAliasedSymbol() : symbol;
    return target?.getDeclarations() ?? [];
}

function globalObjectNames(): ReadonlySet<string> {
    return new Set([ 'global', 'self', 'window' ]);
}

function createReachability(root: StateRoot): (node: TypeScriptMorphNodeType) => boolean {
    const memo = createRecursionSafeMemo<TypeScriptMorphNodeType>();
    return function reaches(node: TypeScriptMorphNodeType): boolean {
        return memo(node, function () {
            return node.getDescendantsOfKind(SyntaxKind.Identifier).some(function (identifier) {
                const declarations = referencedDeclarations(identifier);
                if (declarations.length === 0 || globalObjectNames().has(identifier.getText())) {
                    return root === globalObjectRoot;
                }
                return declarations.some(function (declaration) {
                    const source = declaration.getSourceFile();
                    if (isPackageSource(source)) {
                        return packageRootOf(source) === root;
                    }
                    return !source.isDeclarationFile() && reaches(declaration);
                });
            });
        });
    };
}

function closureOf<Value>(seeds: readonly Value[], expand: (current: Value) => readonly Value[]): ReadonlySet<Value> {
    return breadthFirstClosure(seeds, expand, undefined, undefined);
}

function createImporters(
    sources: readonly SourceFile[],
    resolve: RuntimeModuleResolver
): (module: SourceFile) => ReadonlySet<SourceFile> {
    const direct = new Map<SourceFile, Set<SourceFile>>();
    for (const source of sources) {
        for (const dependency of resolvedDependencies(source, resolve)) {
            direct.set(dependency, (direct.get(dependency) ?? new Set<SourceFile>()).add(source));
        }
    }
    function directImporters(module: SourceFile): readonly SourceFile[] {
        return Array.from(direct.get(module) ?? new Set<SourceFile>());
    }
    const memo = createMemo<SourceFile, ReadonlySet<SourceFile>>();
    return function (module) {
        return memo(module, function () {
            return closureOf(directImporters(module), directImporters);
        });
    };
}

function topLevelStatements(sources: readonly SourceFile[]): readonly Statement[] {
    return sources.flatMap(function (source) {
        return source.getStatements();
    });
}

export function createPackageStateTrust(
    bundleSources: readonly SourceFile[],
    resolve: RuntimeModuleResolver,
    isClean: StatementCleanliness
): PackageStateTrust {
    const sources = bundleSources.filter(function (source) {
        return !isPackageSource(source) && !source.isDeclarationFile();
    });
    const importersOf = createImporters(sources, resolve);
    const stableRoots = createMemo<StateRoot, boolean>();
    const reachingStatements = createMemo<StateRoot, readonly Statement[]>();
    const cleanStatements = createRecursionSafeMemo<Statement>();
    const trustedStatements = createMemo<StateRoot, Memo<Statement, boolean>>();

    function mayRunBefore(earlier: Statement, later: Statement): boolean {
        const earlierSource = earlier.getSourceFile();
        const laterSource = later.getSourceFile();
        if (earlierSource === laterSource) {
            return earlier.getPos() <= later.getPos();
        }
        return !importersOf(laterSource).has(earlierSource) || importersOf(earlierSource).has(laterSource);
    }

    function statementsBefore(root: StateRoot, statement: Statement): readonly Statement[] {
        const candidates = reachingStatements(root, function () {
            return topLevelStatements(sources).filter(createReachability(root));
        });
        function earlierThan(current: Statement): readonly Statement[] {
            return candidates.filter(function (candidate) {
                return !candidate.wasForgotten() && mayRunBefore(candidate, current);
            });
        }
        return Array.from(closureOf(earlierThan(statement), earlierThan));
    }

    function consumersKeepShape(root: StateRoot): boolean {
        return stableRoots(root, function () {
            return rootImportNames(sources, root, resolve).every(function (name) {
                return bindingShapeIsStable(name, constant(true));
            });
        });
    }

    return {
        consumersKeepShape,
        trustsAt(root, statement) {
            const trusted = trustedStatements(root, createMemo<Statement, boolean>);
            return trusted(statement, function () {
                return consumersKeepShape(root) && statementsBefore(root, statement).every(function (earlier) {
                    return cleanStatements(earlier, function () {
                        return isClean(earlier);
                    });
                });
            });
        }
    };
}
