import type { SourceFile } from 'ts-morph';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { Allocation, LocalScope } from './abstract-value.ts';
import { createLocalScope } from './evaluation-context.ts';
import {
    initializeModuleScope,
    type ModuleEvaluation,
    type ModuleInitializationState
} from './package-module-initialization.ts';
import { packageRootOf, resolvedDependencies, staticDependencies } from './package-module-graph.ts';
import { createStateJournal } from './state-journal.ts';

type ModuleEvaluations = (source: SourceFile) => ModuleEvaluation;

export type PackageScopes = (source: SourceFile, moduleEvaluation: ModuleEvaluations) => LocalScope;

export type PackageState = {
    readonly scopeOf: PackageScopes;
    readonly rootOf: (allocation: Allocation) => string | undefined;
};

type RootRegistry = {
    readonly register: (allocation: Allocation) => void;
    readonly withdraw: (allocation: Allocation) => void;
    readonly trusts: (allocation: Allocation) => boolean;
};

function createRootState(registry: RootRegistry): ModuleInitializationState {
    let current: Allocation = {};
    registry.register(current);
    return {
        allocation() {
            return current;
        },
        journal: createStateJournal(),
        trusts: registry.trusts,
        fail() {
            registry.withdraw(current);
            current = {};
        }
    };
}

function bundleEntriesByRoot(
    bundleSources: readonly SourceFile[],
    resolve: RuntimeModuleResolver
): ReadonlyMap<string, readonly SourceFile[]> {
    const entries = new Map<string, SourceFile[]>();
    const modules = bundleSources.flatMap(function (source) {
        return resolvedDependencies(source, resolve);
    });
    for (const module of modules) {
        const root = packageRootOf(module);
        entries.set(root, [ ...entries.get(root) ?? [], module ]);
    }
    return entries;
}

type PackageInitialization = {
    readonly bundleSources: readonly SourceFile[];
    readonly resolve: RuntimeModuleResolver;
    readonly startRoot: (root: string) => void;
    readonly roots: (root: string) => RootRegistry;
    readonly defineScope: (module: SourceFile, scope: LocalScope) => void;
};

function initializeRoot(
    initialization: PackageInitialization,
    start: SourceFile,
    moduleEvaluation: ModuleEvaluations
): void {
    const root = packageRootOf(start);
    initialization.startRoot(root);
    const state = createRootState(initialization.roots(root));
    const visited = new Set<SourceFile>();
    function visit(module: SourceFile): void {
        if (visited.has(module)) {
            return;
        }
        visited.add(module);
        for (const dependency of staticDependencies(module)) {
            if (packageRootOf(dependency) === root) {
                visit(dependency);
            }
        }
        initialization.defineScope(module, initializeModuleScope(module, moduleEvaluation(module), state));
    }
    const entries = bundleEntriesByRoot(initialization.bundleSources, initialization.resolve).get(root) ?? [];
    for (const entry of [ ...entries, start ]) {
        visit(entry);
    }
    if (!state.journal.isRestored()) {
        state.fail();
    }
}

export function createPackageState(bundleSources: readonly SourceFile[], resolve: RuntimeModuleResolver): PackageState {
    const scopes = new Map<SourceFile, LocalScope>();
    const initializedRoots = new Set<string>();
    const roots = new WeakMap<Allocation, string>();
    const initialization: PackageInitialization = {
        bundleSources,
        resolve,
        startRoot(root) {
            initializedRoots.add(root);
        },
        roots(root) {
            return {
                register(allocation) {
                    roots.set(allocation, root);
                },
                withdraw(allocation) {
                    roots.delete(allocation);
                },
                trusts(allocation) {
                    return roots.has(allocation);
                }
            };
        },
        defineScope(module, scope) {
            scopes.set(module, scope);
        }
    };
    const scopeOf: PackageScopes = function (source, moduleEvaluation) {
        if (!initializedRoots.has(packageRootOf(source))) {
            initializeRoot(initialization, source, moduleEvaluation);
        }
        return scopes.get(source) ?? createLocalScope(new Map());
    };
    return {
        scopeOf,
        rootOf(allocation) {
            return roots.get(allocation);
        }
    };
}
