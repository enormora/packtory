import type { SourceFile, ts } from 'ts-morph';
import type { RuntimeModuleResolver } from '../runtime-module-resolution.ts';
import type { AllocatedRecord, Allocation, LocalScope } from './abstract-value.ts';
import { createOrdinaryRecord } from './object-model.ts';
import { globalObjectRoot, type StateRoot } from './global-object.ts';
import { createLocalScope } from './evaluation-context.ts';
import {
    initializeModuleScope,
    type ModuleEvaluation,
    type ModuleInitializationState
} from './package-module-initialization.ts';
import { packageRootOf, resolvedDependencies, staticDependencies } from './package-module-graph.ts';
import { createStateJournal } from './state-journal.ts';

type ModuleEvaluations = (source: SourceFile) => ModuleEvaluation;

type PackageScopes = (source: SourceFile, moduleEvaluation: ModuleEvaluations) => LocalScope;

export type PackageState = {
    readonly scopeOf: PackageScopes;
    readonly globalObject: AllocatedRecord;
    readonly rootOf: (allocation: Allocation) => StateRoot | undefined;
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

function indexPackageEntries(
    bundleSource: SourceFile,
    resolve: RuntimeModuleResolver
): ReadonlyMap<string, readonly SourceFile[]> {
    const entries = new Map<string, SourceFile[]>();
    for (const module of resolvedDependencies(bundleSource, resolve)) {
        const root = packageRootOf(module);
        const modules = entries.get(root) ?? [];
        modules.push(module);
        entries.set(root, modules);
    }
    return entries;
}

function readBundlePackageEntries(
    sources: readonly SourceFile[],
    resolve: RuntimeModuleResolver
): (root: string) => readonly SourceFile[] {
    const bySnapshot = new WeakMap<ts.SourceFile, ReadonlyMap<string, readonly SourceFile[]>>();
    return function (root) {
        return sources.flatMap(function (source) {
            const snapshot = source.compilerNode;
            const entries = bySnapshot.get(snapshot) ?? indexPackageEntries(source, resolve);
            bySnapshot.set(snapshot, entries);
            return entries.get(root) ?? [];
        });
    };
}

type PackageInitialization = {
    readonly entriesForRoot: (root: string) => readonly SourceFile[];
    readonly globalObject: AllocatedRecord;
    readonly startRoot: (root: string) => void;
    readonly roots: (root: string) => RootRegistry;
    readonly defineScope: (module: SourceFile, scope: LocalScope) => void;
};

function settleRoot(state: ModuleInitializationState, globalObject: AllocatedRecord): void {
    state.journal.commit(globalObject);
    if (!state.journal.isRestored()) {
        state.fail();
    }
}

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
    const entries = initialization.entriesForRoot(root);
    for (const entry of [ ...entries, start ]) {
        visit(entry);
    }
    settleRoot(state, initialization.globalObject);
}

export function createPackageState(bundleSources: readonly SourceFile[], resolve: RuntimeModuleResolver): PackageState {
    const scopes = new Map<SourceFile, LocalScope>();
    const initializedRoots = new Set<string>();
    const roots = new WeakMap<Allocation, StateRoot>();
    const globalAllocation: Allocation = {};
    roots.set(globalAllocation, globalObjectRoot);
    const globalObject = createOrdinaryRecord(globalAllocation, 'global');
    const initialization: PackageInitialization = {
        entriesForRoot: readBundlePackageEntries(bundleSources, resolve),
        globalObject,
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
        globalObject,
        rootOf(allocation) {
            return roots.get(allocation);
        }
    };
}
